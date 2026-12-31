package main

import (
	"archive/zip"
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func buildFakeSFX(t *testing.T, stubLen int, files map[string]string) string {
	t.Helper()
	var buf bytes.Buffer
	stub := make([]byte, stubLen)
	copy(stub, []byte("MZfakePEstub"))
	buf.Write(stub)

	zw := zip.NewWriter(&buf)
	for name, content := range files {
		w, err := zw.Create(name)
		if err != nil {
			t.Fatalf("create zip entry %s: %v", name, err)
		}
		if _, err := w.Write([]byte(content)); err != nil {
			t.Fatalf("write zip entry %s: %v", name, err)
		}
	}
	if err := zw.Close(); err != nil {
		t.Fatalf("close zip: %v", err)
	}
	sfxPath := filepath.Join(t.TempDir(), "test-role.exe")
	if err := os.WriteFile(sfxPath, buf.Bytes(), 0o755); err != nil {
		t.Fatalf("write sfx: %v", err)
	}
	return sfxPath
}

func TestSFXExtractCacheAndRoleIsolation(t *testing.T) {
	sfx := buildFakeSFX(t, 65536, map[string]string{
		"比赛频道.txt":                "default_chan_123\n",
		"程序文件/启动本端.py":            "print('ok')\n",
		"程序文件/live_server.py":     "print('srv')\n",
		"程序文件/runtime/python.exe": "fake",
	})

	f, zr, err := openSelfArchive(sfx)
	if err != nil {
		t.Fatalf("openSelfArchive failed: %v", err)
	}
	defer f.Close()

	fp := zipFingerprint(zr)
	if len(fp) != 12 {
		t.Fatalf("expected 12-char fingerprint, got %q", fp)
	}

	baseDir := t.TempDir()
	dirA := resolveExtractDir(baseDir, "player-a", fp)
	dirB := resolveExtractDir(baseDir, "player-b", fp)
	if dirA == dirB || !strings.Contains(dirA, "player-a") || !strings.Contains(dirB, "player-b") {
		t.Fatalf("roles must isolate cache dirs: A=%s B=%s", dirA, dirB)
	}

	// A running bridge may still be serving browser assets from the previous version.
	oldA := filepath.Join(baseDir, "player-a", "v-oldversion00")
	staleTmp := filepath.Join(baseDir, "player-a", "v-stale.tmp-1-1")
	freshTmp := filepath.Join(baseDir, "player-a", "v-fresh.tmp-1-1")
	dirDirector := filepath.Join(baseDir, "director", "v-active123456")
	for _, d := range []string{oldA, staleTmp, freshTmp, dirDirector} {
		if err := os.MkdirAll(d, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	yesterday := time.Now().Add(-48 * time.Hour)
	if err := os.Chtimes(staleTmp, yesterday, yesterday); err != nil {
		t.Fatal(err)
	}

	if err := extractZipReader(zr, dirA, fp); err != nil {
		t.Fatalf("extractZipReader failed: %v", err)
	}
	if !isExtractedValid(dirA, fp, zr) {
		t.Fatalf("expected valid extracted cache at %s", dirA)
	}
	// Removing bundled runtime/python.exe must invalidate cache so next launch auto-heals
	if err := os.Remove(filepath.Join(dirA, "程序文件", "runtime", "python.exe")); err != nil {
		t.Fatal(err)
	}
	if isExtractedValid(dirA, fp, zr) {
		t.Fatalf("expected missing runtime/python.exe to invalidate extracted cache")
	}
	cleanupAbandonedExtractions(filepath.Dir(dirA))
	if _, err := os.Stat(oldA); err != nil {
		t.Fatalf("previous version may still be running: %v", err)
	}
	if _, err := os.Stat(staleTmp); !os.IsNotExist(err) {
		t.Fatalf("abandoned temporary cache should be cleaned up: %v", err)
	}
	if _, err := os.Stat(freshTmp); err != nil {
		t.Fatalf("another launch may still be extracting: %v", err)
	}
	if _, err := os.Stat(dirDirector); err != nil {
		t.Fatalf("director cache must NOT be touched when cleaning player-a: %v", err)
	}
}

func TestExternalChannelSyncAndRestore(t *testing.T) {
	sfx := buildFakeSFX(t, 4096, map[string]string{
		"比赛频道.txt":            "jiuyu_default_ch\n",
		"程序文件/启动本端.py":        "pass\n",
		"程序文件/live_server.py": "pass\n",
	})
	f, zr, err := openSelfArchive(sfx)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()

	extractDir := filepath.Join(t.TempDir(), "v-test")
	if err := extractZipReader(zr, extractDir, "testfp"); err != nil {
		t.Fatal(err)
	}

	exeDir := filepath.Dir(sfx)
	extChan := filepath.Join(exeDir, "比赛频道.txt")
	// 1. Write UTF-8 BOM external channel override
	if err := os.WriteFile(extChan, append([]byte{0xEF, 0xBB, 0xBF}, []byte("temp_override_999\r\n")...), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := syncExternalChannel(exeDir, extractDir, zr); err != nil {
		t.Fatal(err)
	}
	got, _ := os.ReadFile(filepath.Join(extractDir, "比赛频道.txt"))
	if strings.TrimSpace(string(got)) != "temp_override_999" {
		t.Fatalf("expected temp_override_999, got %q", string(got))
	}

	// 2. Delete external override -> must automatically restore bundled default!
	if err := os.Remove(extChan); err != nil {
		t.Fatal(err)
	}
	if err := syncExternalChannel(exeDir, extractDir, zr); err != nil {
		t.Fatal(err)
	}
	got2, _ := os.ReadFile(filepath.Join(extractDir, "比赛频道.txt"))
	if strings.TrimSpace(string(got2)) != "jiuyu_default_ch" {
		t.Fatalf("expected restored default jiuyu_default_ch, got %q", string(got2))
	}
}

func TestSafeJoinBlocksTraversal(t *testing.T) {
	base := t.TempDir()
	bad := []string{"../evil.txt", "/etc/passwd", "C:\\Windows\\win.ini", "a/../../escape", "nul\x00byte"}
	for _, p := range bad {
		if _, err := safeJoin(base, p); err == nil {
			t.Fatalf("expected safeJoin to reject %q", p)
		}
	}
	ok, err := safeJoin(base, "程序文件/live_server.py")
	if err != nil || !strings.HasSuffix(ok, filepath.Join("程序文件", "live_server.py")) {
		t.Fatalf("expected valid path, got %q err=%v", ok, err)
	}
}

func TestPrepareExternalAvatarsDir(t *testing.T) {
	dir := t.TempDir()
	got := prepareExternalAvatarsDir(dir, "director")
	expected := filepath.Join(dir, avatarsDirName)
	if got != expected {
		t.Fatalf("expected %q, got %q", expected, got)
	}
	info, err := os.Stat(got)
	if err != nil || !info.IsDir() {
		t.Fatalf("expected director role to create external 选手头像 dir, err=%v", err)
	}
	playerDir := t.TempDir()
	gotPlayer := prepareExternalAvatarsDir(playerDir, "player-a")
	if _, err := os.Stat(gotPlayer); !os.IsNotExist(err) {
		t.Fatalf("player role should not auto-create 选手头像 dir")
	}
}

func TestExternalBrokerSyncAndRemove(t *testing.T) {
	exeDir := t.TempDir()
	extractDir := t.TempDir()
	extBroker := filepath.Join(exeDir, "同步服务器.txt")
	dstBroker := filepath.Join(extractDir, "同步服务器.txt")

	raw := append([]byte{0xEF, 0xBB, 0xBF}, []byte("# 备用同步节点\r\nwss://broker.hivemq.com:8884/mqtt\r\n")...)
	if err := os.WriteFile(extBroker, raw, 0o644); err != nil {
		t.Fatal(err)
	}
	if err := syncExternalBroker(exeDir, extractDir); err != nil {
		t.Fatal(err)
	}
	got, err := os.ReadFile(dstBroker)
	if err != nil {
		t.Fatalf("expected synced broker file: %v", err)
	}
	if strings.TrimSpace(string(got)) != "wss://broker.hivemq.com:8884/mqtt" {
		t.Fatalf("unexpected synced broker value: %q", string(got))
	}

	if err := os.Remove(extBroker); err != nil {
		t.Fatal(err)
	}
	if err := syncExternalBroker(exeDir, extractDir); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(dstBroker); !os.IsNotExist(err) {
		t.Fatalf("expected extracted 同步服务器.txt to be removed when external file is deleted")
	}
}
