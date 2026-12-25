package main

import (
	"archive/zip"
	"bufio"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"sort"
	"strings"
	"syscall"
	"time"
)

// Compile-time metadata injected via -ldflags -X for each of the 4 role EXEs.
var (
	appTitle   = "旧雨杯"
	roleKey    = "default"
	appVersion = "2026.12.08-wuwa63"
)

const (
	extractedMarkerFile  = ".extracted-ok"
	externalChannelMark  = ".external-channel-applied"
	channelFileName      = "比赛频道.txt"
	brokerFileName       = "同步服务器.txt"
	avatarsDirName       = "选手头像"
	appSubdirName        = "程序文件"
	launcherScriptName   = "启动本端.py"
	liveServerScriptName = "live_server.py"
)

type cliOptions struct {
	extractOnly bool
	showVersion bool
	extractDir  string
	pythonPath  string
	passArgs    []string
}

func parseArgs(args []string) (cliOptions, error) {
	var opts cliOptions
	for i := 0; i < len(args); i++ {
		arg := args[i]
		switch {
		case arg == "--extract-only":
			opts.extractOnly = true
		case arg == "--version":
			opts.showVersion = true
		case arg == "--extract-dir":
			if i+1 >= len(args) {
				return opts, errors.New("参数错误：--extract-dir 缺少目录参数")
			}
			i++
			opts.extractDir = args[i]
		case strings.HasPrefix(arg, "--extract-dir="):
			opts.extractDir = strings.TrimPrefix(arg, "--extract-dir=")
		case arg == "--python":
			if i+1 >= len(args) {
				return opts, errors.New("参数错误：--python 缺少可执行文件路径")
			}
			i++
			opts.pythonPath = args[i]
		case strings.HasPrefix(arg, "--python="):
			opts.pythonPath = strings.TrimPrefix(arg, "--python=")
		default:
			opts.passArgs = append(opts.passArgs, arg)
		}
	}
	return opts, nil
}

func sanitizeRole(role string) string {
	role = strings.TrimSpace(role)
	if role == "" {
		return "default"
	}
	var b strings.Builder
	for _, r := range role {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '-' || r == '_' {
			b.WriteRune(r)
		}
	}
	if b.Len() == 0 {
		return "default"
	}
	return b.String()
}

func openSelfArchive(exePath string) (*os.File, *zip.Reader, error) {
	f, err := os.Open(exePath)
	if err != nil {
		return nil, nil, fmt.Errorf("无法打开程序自身: %w", err)
	}
	info, err := f.Stat()
	if err != nil {
		_ = f.Close()
		return nil, nil, fmt.Errorf("无法读取程序信息: %w", err)
	}
	zr, err := zip.NewReader(f, info.Size())
	if err != nil {
		_ = f.Close()
		return nil, nil, fmt.Errorf("程序未包含有效的内置资源包: %w", err)
	}
	return f, zr, nil
}

func zipFingerprint(zr *zip.Reader) string {
	type item struct {
		name string
		size uint64
		crc  uint32
		comp uint64
	}
	items := make([]item, 0, len(zr.File))
	for _, f := range zr.File {
		items = append(items, item{
			name: f.Name,
			size: f.UncompressedSize64,
			crc:  f.CRC32,
			comp: f.CompressedSize64,
		})
	}
	sort.Slice(items, func(i, j int) bool { return items[i].name < items[j].name })
	h := sha256.New()
	_, _ = fmt.Fprintf(h, "%s|%s\n", roleKey, appVersion)
	for _, it := range items {
		_, _ = fmt.Fprintf(h, "%s|%d|%08x|%d\n", it.name, it.size, it.crc, it.comp)
	}
	return hex.EncodeToString(h.Sum(nil))[:12]
}

func defaultCacheBaseDir() (string, error) {
	if local := strings.TrimSpace(os.Getenv("LOCALAPPDATA")); local != "" {
		return filepath.Join(local, "JiuyuCup"), nil
	}
	cacheDir, err := os.UserCacheDir()
	if err != nil || strings.TrimSpace(cacheDir) == "" {
		return "", fmt.Errorf("无法确定本地运行目录: %w", err)
	}
	return filepath.Join(cacheDir, "JiuyuCup"), nil
}

func resolveExtractDir(baseDir, role, fp string) string {
	return filepath.Join(baseDir, sanitizeRole(role), "v-"+fp)
}

func safeJoin(destDir, entryName string) (string, error) {
	if strings.ContainsRune(entryName, '\x00') {
		return "", fmt.Errorf("检测到非法压缩路径: %q", entryName)
	}
	normalized := strings.ReplaceAll(entryName, "\\", "/")
	if strings.HasPrefix(normalized, "/") || strings.Contains(normalized, ":") {
		return "", fmt.Errorf("检测到非法压缩路径: %q", entryName)
	}
	cleaned := filepath.Clean(filepath.FromSlash(normalized))
	if cleaned == "." || cleaned == ".." || strings.HasPrefix(cleaned, ".."+string(os.PathSeparator)) {
		return "", fmt.Errorf("压缩路径越界: %q", entryName)
	}
	baseAbs, err := filepath.Abs(destDir)
	if err != nil {
		return "", err
	}
	target := filepath.Join(baseAbs, cleaned)
	rel, err := filepath.Rel(baseAbs, target)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(os.PathSeparator)) {
		return "", fmt.Errorf("压缩路径越界: %q", entryName)
	}
	return target, nil
}

func archiveHasEntry(zr *zip.Reader, targetName string) bool {
	if zr == nil {
		return false
	}
	for _, f := range zr.File {
		if strings.ReplaceAll(f.Name, "\\", "/") == targetName {
			return true
		}
	}
	return false
}

func isExtractedValid(dir, fp string, zr *zip.Reader) bool {
	marker, err := os.ReadFile(filepath.Join(dir, extractedMarkerFile))
	if err != nil || strings.TrimSpace(string(marker)) != fp {
		return false
	}
	required := []string{
		filepath.Join(dir, appSubdirName, launcherScriptName),
		filepath.Join(dir, appSubdirName, liveServerScriptName),
	}
	if archiveHasEntry(zr, appSubdirName+"/runtime/python.exe") {
		required = append(required, filepath.Join(dir, appSubdirName, "runtime", "python.exe"))
	}
	for _, p := range required {
		if info, err := os.Stat(p); err != nil || info.IsDir() {
			return false
		}
	}
	return true
}

func extractZipReader(zr *zip.Reader, destDir, fp string) error {
	parent := filepath.Dir(destDir)
	if err := os.MkdirAll(parent, 0o755); err != nil {
		return fmt.Errorf("创建父目录失败: %w", err)
	}
	tmpDir := fmt.Sprintf("%s.tmp-%d-%d", destDir, os.Getpid(), time.Now().UnixNano())
	if err := os.MkdirAll(tmpDir, 0o755); err != nil {
		return fmt.Errorf("创建运行目录失败: %w", err)
	}
	keepTmp := false
	defer func() {
		if !keepTmp {
			_ = os.RemoveAll(tmpDir)
		}
	}()

	for _, f := range zr.File {
		if strings.HasSuffix(f.Name, "/") {
			target, err := safeJoin(tmpDir, strings.TrimSuffix(f.Name, "/"))
			if err != nil {
				return err
			}
			if err := os.MkdirAll(target, 0o755); err != nil {
				return fmt.Errorf("创建目录失败: %w", err)
			}
			continue
		}
		target, err := safeJoin(tmpDir, f.Name)
		if err != nil {
			return err
		}
		if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
			return fmt.Errorf("创建父目录失败: %w", err)
		}
		rc, err := f.Open()
		if err != nil {
			return fmt.Errorf("打开内置文件失败 (%s): %w", f.Name, err)
		}
		mode := f.Mode()
		if mode == 0 {
			mode = 0o644
		}
		out, err := os.OpenFile(target, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, mode)
		if err != nil {
			_ = rc.Close()
			return fmt.Errorf("写入文件失败 (%s): %w", f.Name, err)
		}
		_, copyErr := io.Copy(out, rc)
		closeOutErr := out.Close()
		closeInErr := rc.Close()
		if copyErr != nil {
			return fmt.Errorf("解压文件失败 (%s): %w", f.Name, copyErr)
		}
		if closeOutErr != nil {
			return fmt.Errorf("关闭文件失败 (%s): %w", f.Name, closeOutErr)
		}
		if closeInErr != nil {
			return fmt.Errorf("关闭内置文件失败 (%s): %w", f.Name, closeInErr)
		}
	}

	if err := os.WriteFile(filepath.Join(tmpDir, extractedMarkerFile), []byte(fp+"\n"), 0o644); err != nil {
		return fmt.Errorf("写入解压标记失败: %w", err)
	}

	if _, err := os.Stat(destDir); err == nil {
		if isExtractedValid(destDir, fp, zr) {
			return nil
		}
		_ = os.RemoveAll(destDir)
	}
	var renameErr error
	for attempt := 0; attempt < 5; attempt++ {
		if _, err := os.Stat(destDir); err == nil {
			if isExtractedValid(destDir, fp, zr) {
				return nil
			}
			_ = os.RemoveAll(destDir)
		}
		if renameErr = os.Rename(tmpDir, destDir); renameErr == nil {
			keepTmp = true
			return nil
		}
		if isExtractedValid(destDir, fp, zr) {
			return nil
		}
		time.Sleep(time.Duration(attempt+1) * 120 * time.Millisecond)
	}
	return fmt.Errorf("准备运行环境失败（目录可能被杀毒软件或旧进程占用）: %w", renameErr)
}

func cleanupOldVersions(roleDir, keepDirName string) {
	entries, err := os.ReadDir(roleDir)
	if err != nil {
		return
	}
	for _, entry := range entries {
		if !entry.IsDir() {
			continue
		}
		name := entry.Name()
		if name == keepDirName {
			continue
		}
		if strings.HasPrefix(name, "v-") {
			if strings.Contains(name, ".tmp-") {
				if info, err := entry.Info(); err == nil && time.Since(info.ModTime()) > 24*time.Hour {
					_ = os.RemoveAll(filepath.Join(roleDir, name))
				}
				continue
			}
			_ = os.RemoveAll(filepath.Join(roleDir, name))
		}
	}
}

func readBundledEntry(zr *zip.Reader, targetName string) ([]byte, bool, error) {
	for _, f := range zr.File {
		if strings.ReplaceAll(f.Name, "\\", "/") == targetName {
			rc, err := f.Open()
			if err != nil {
				return nil, false, err
			}
			data, readErr := io.ReadAll(rc)
			_ = rc.Close()
			return data, true, readErr
		}
	}
	return nil, false, nil
}

func syncExternalChannel(exeDir, extractDir string, zr *zip.Reader) error {
	extPath := filepath.Join(exeDir, channelFileName)
	dstPath := filepath.Join(extractDir, channelFileName)
	markPath := filepath.Join(extractDir, externalChannelMark)

	raw, err := os.ReadFile(extPath)
	if err == nil {
		trimmed := strings.TrimSpace(string(bytes.TrimPrefix(raw, []byte{0xEF, 0xBB, 0xBF})))
		if trimmed != "" {
			if writeErr := os.WriteFile(dstPath, []byte(trimmed+"\n"), 0o644); writeErr != nil {
				return fmt.Errorf("同步 比赛频道.txt 失败: %w", writeErr)
			}
			_ = os.WriteFile(markPath, []byte("1\n"), 0o644)
			fmt.Println("已同步同级目录的 比赛频道.txt 配置。")
			return nil
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("读取同级目录 比赛频道.txt 失败: %w", err)
	}

	// If user previously overrode channel via external file and later deleted it, restore default channel.
	if _, markErr := os.Stat(markPath); markErr == nil {
		bundled, found, readErr := readBundledEntry(zr, channelFileName)
		if readErr == nil && found {
			if writeErr := os.WriteFile(dstPath, bundled, 0o644); writeErr != nil {
				return fmt.Errorf("恢复默认 比赛频道.txt 失败: %w", writeErr)
			}
			_ = os.Remove(markPath)
			fmt.Println("未检测到同级 比赛频道.txt，已恢复内置默认比赛频道。")
		}
	}
	return nil
}

func firstConfigValueLine(raw []byte) string {
	text := string(bytes.TrimPrefix(raw, []byte{0xEF, 0xBB, 0xBF}))
	for _, line := range strings.Split(text, "\n") {
		trimmed := strings.TrimSpace(line)
		if trimmed == "" || strings.HasPrefix(trimmed, "#") {
			continue
		}
		return trimmed
	}
	return ""
}

func syncExternalBroker(exeDir, extractDir string) error {
	extPath := filepath.Join(exeDir, brokerFileName)
	dstPath := filepath.Join(extractDir, brokerFileName)

	raw, err := os.ReadFile(extPath)
	if err == nil {
		trimmed := firstConfigValueLine(raw)
		if trimmed != "" {
			if writeErr := os.WriteFile(dstPath, []byte(trimmed+"\n"), 0o644); writeErr != nil {
				return fmt.Errorf("同步 同步服务器.txt 失败: %w", writeErr)
			}
			fmt.Println("已同步同级目录的 同步服务器.txt 配置。")
			return nil
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("读取同级目录 同步服务器.txt 失败: %w", err)
	}

	if _, statErr := os.Stat(dstPath); statErr == nil {
		_ = os.Remove(dstPath)
	}
	return nil
}

func prepareExternalAvatarsDir(exeDir, role string) string {
	avatarsDir := filepath.Join(exeDir, avatarsDirName)
	if role == "director" {
		_ = os.MkdirAll(avatarsDir, 0o755)
	}
	return avatarsDir
}

func resolvePythonBinary(extractDir, override string) (string, error) {
	if override != "" {
		if info, err := os.Stat(override); err != nil || info.IsDir() {
			return "", fmt.Errorf("指定的 Python 不存在: %s", override)
		}
		return override, nil
	}
	embedded := filepath.Join(extractDir, appSubdirName, "runtime", "python.exe")
	if info, err := os.Stat(embedded); err == nil && !info.IsDir() {
		return embedded, nil
	}
	return "", fmt.Errorf("内置 Python 运行时缺失: %s", embedded)
}

func runLauncherWithArchive(exePath string, opts cliOptions) error {
	f, zr, err := openSelfArchive(exePath)
	if err != nil {
		return err
	}
	defer func() { _ = f.Close() }()

	fp := zipFingerprint(zr)
	extractDir := opts.extractDir
	managedCache := extractDir == ""
	if managedCache {
		baseDir, err := defaultCacheBaseDir()
		if err != nil {
			return err
		}
		extractDir = resolveExtractDir(baseDir, roleKey, fp)
	}

	if isExtractedValid(extractDir, fp, zr) {
		fmt.Printf("[%s] 已命中本地缓存（版本 %s / %s）\n", appTitle, appVersion, fp)
	} else {
		fmt.Printf("[%s] 首次启动，正在释放运行环境（版本 %s）...\n", appTitle, appVersion)
		if err := extractZipReader(zr, extractDir, fp); err != nil {
			return err
		}
		fmt.Printf("[%s] 首次启动解压完成。\n", appTitle)
	}

	if managedCache {
		cleanupOldVersions(filepath.Dir(extractDir), filepath.Base(extractDir))
	}

	exeDir := filepath.Dir(exePath)
	if err := syncExternalChannel(exeDir, extractDir, zr); err != nil {
		fmt.Fprintf(os.Stderr, "警告：%v\n", err)
	}
	if err := syncExternalBroker(exeDir, extractDir); err != nil {
		fmt.Fprintf(os.Stderr, "警告：%v\n", err)
	}
	avatarsDir := prepareExternalAvatarsDir(exeDir, roleKey)

	if opts.extractOnly {
		fmt.Println(extractDir)
		return nil
	}

	pyBin, err := resolvePythonBinary(extractDir, opts.pythonPath)
	if err != nil {
		return err
	}
	launcherScript := filepath.Join(extractDir, appSubdirName, launcherScriptName)
	if info, err := os.Stat(launcherScript); err != nil || info.IsDir() {
		return fmt.Errorf("缺少运行组件: %s", launcherScript)
	}

	releaseJob := attachProcessTreeGuard()
	defer releaseJob()

	cmdArgs := append([]string{"-X", "utf8", launcherScript}, opts.passArgs...)
	cmd := exec.Command(pyBin, cmdArgs...)
	cmd.Dir = extractDir
	cmd.Stdin = os.Stdin
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	cmd.Env = append(os.Environ(), "PYTHONUTF8=1", "JIUYU_EXTERNAL_AVATARS_DIR="+avatarsDir)

	if err := cmd.Start(); err != nil {
		return fmt.Errorf("启动服务失败: %w", err)
	}

	sigCh := make(chan os.Signal, 2)
	signal.Notify(sigCh, os.Interrupt, syscall.SIGTERM)
	doneCh := make(chan error, 1)
	go func() {
		doneCh <- cmd.Wait()
	}()

	var waitErr error
	select {
	case waitErr = <-doneCh:
	case <-sigCh:
		fmt.Println("\n正在停止本地服务...")
		if cmd.Process != nil {
			_ = cmd.Process.Signal(os.Interrupt)
		}
		select {
		case waitErr = <-doneCh:
		case <-time.After(3 * time.Second):
			if cmd.Process != nil {
				_ = cmd.Process.Kill()
			}
			waitErr = <-doneCh
		}
		signal.Stop(sigCh)
		return nil
	}
	signal.Stop(sigCh)

	if waitErr != nil {
		return fmt.Errorf("服务运行异常: %w", waitErr)
	}
	return nil
}

func pauseBeforeExit() {
	if !isInteractiveConsole() {
		return
	}
	fmt.Print("\n请保留上方提示并联系组织者，按回车键关闭窗口...")
	_, _ = bufio.NewReader(os.Stdin).ReadString('\n')
}

func main() {
	initConsole(appTitle)
	opts, err := parseArgs(os.Args[1:])
	if err != nil {
		fmt.Fprintf(os.Stderr, "启动未完成：%v\n", err)
		pauseBeforeExit()
		os.Exit(1)
	}
	if opts.showVersion {
		fmt.Printf("%s | role=%s | version=%s\n", appTitle, roleKey, appVersion)
		return
	}
	exePath, err := os.Executable()
	if err != nil {
		fmt.Fprintf(os.Stderr, "启动未完成：无法获取程序路径: %v\n", err)
		pauseBeforeExit()
		os.Exit(1)
	}
	if err := runLauncherWithArchive(exePath, opts); err != nil {
		fmt.Fprintf(os.Stderr, "启动未完成：%v\n", err)
		pauseBeforeExit()
		os.Exit(1)
	}
}
