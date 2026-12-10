//go:build windows

package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"unsafe"
)

const (
	utf8CodePage = 65001
)

var (
	kernel32               = syscall.NewLazyDLL("kernel32.dll")
	procSetConsoleOutputCP = kernel32.NewProc("SetConsoleOutputCP")
	procSetConsoleCP       = kernel32.NewProc("SetConsoleCP")
	procSetConsoleTitleW   = kernel32.NewProc("SetConsoleTitleW")
)

func initConsole(title string) {
	_, _, _ = procSetConsoleOutputCP.Call(utf8CodePage)
	_, _, _ = procSetConsoleCP.Call(utf8CodePage)
	if title != "" {
		if ptr, err := syscall.UTF16PtrFromString(title); err == nil {
			_, _, _ = procSetConsoleTitleW.Call(uintptr(unsafe.Pointer(ptr)))
		}
	}
}

func openBrowser(url string) {
	relPaths := []string{
		`Google\Chrome\Application\chrome.exe`,
		`Microsoft\Edge\Application\msedge.exe`,
	}
	envKeys := []string{"PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA"}
	for _, rel := range relPaths {
		for _, k := range envKeys {
			base := os.Getenv(k)
			if base == "" {
				continue
			}
			full := filepath.Join(base, rel)
			if info, err := os.Stat(full); err == nil && !info.IsDir() {
				cmd := exec.Command(full, url)
				if err := cmd.Start(); err == nil {
					return
				}
			}
		}
	}
	_ = exec.Command("explorer.exe", url).Start()
}
