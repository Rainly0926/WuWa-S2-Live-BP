//go:build windows

package main

import (
	"syscall"
	"unsafe"
)

const (
	jobObjectExtendedLimitInformation = 9
	jobObjectLimitBreakawayOK         = 0x00000800
	jobObjectLimitKillOnJobClose      = 0x00002000
	utf8CodePage                      = 65001
)

type jobObjectBasicLimitInfo struct {
	PerProcessUserTimeLimit int64
	PerJobUserTimeLimit     int64
	LimitFlags              uint32
	MinimumWorkingSetSize   uintptr
	MaximumWorkingSetSize   uintptr
	ActiveProcessLimit      uint32
	Affinity                uintptr
	PriorityClass           uint32
	SchedulingClass         uint32
}

type ioCounters struct {
	ReadOperationCount  uint64
	WriteOperationCount uint64
	OtherOperationCount uint64
	ReadTransferCount   uint64
	WriteTransferCount  uint64
	OtherTransferCount  uint64
}

type jobObjectExtendedLimitInfo struct {
	BasicLimitInformation jobObjectBasicLimitInfo
	IoInfo                ioCounters
	ProcessMemoryLimit    uintptr
	JobMemoryLimit        uintptr
	PeakProcessMemoryUsed uintptr
	PeakJobMemoryUsed     uintptr
}

var (
	kernel32                 = syscall.NewLazyDLL("kernel32.dll")
	procSetConsoleOutputCP   = kernel32.NewProc("SetConsoleOutputCP")
	procSetConsoleCP         = kernel32.NewProc("SetConsoleCP")
	procSetConsoleTitleW     = kernel32.NewProc("SetConsoleTitleW")
	procCreateJobObjectW     = kernel32.NewProc("CreateJobObjectW")
	procSetInfoJobObject     = kernel32.NewProc("SetInformationJobObject")
	procAssignProcessToJob   = kernel32.NewProc("AssignProcessToJobObject")
	procGetCurrentProcess    = kernel32.NewProc("GetCurrentProcess")
	procGetConsoleMode       = kernel32.NewProc("GetConsoleMode")
	procGetStdHandle         = kernel32.NewProc("GetStdHandle")
	stdInputHandle           = ^uintptr(10 - 1) // STD_INPUT_HANDLE = (DWORD)-10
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

// attachProcessTreeGuard binds the current process to a Windows Job Object with
// KILL_ON_JOB_CLOSE | BREAKAWAY_OK so closing the console cleans up Python/live_server
// while allowing handoff_launcher.py to launch Chrome/Edge with CREATE_BREAKAWAY_FROM_JOB.
func attachProcessTreeGuard() func() {
	job, _, _ := procCreateJobObjectW.Call(0, 0)
	if job == 0 {
		return func() {}
	}
	var info jobObjectExtendedLimitInfo
	info.BasicLimitInformation.LimitFlags = jobObjectLimitKillOnJobClose | jobObjectLimitBreakawayOK
	ok, _, _ := procSetInfoJobObject.Call(
		job,
		jobObjectExtendedLimitInformation,
		uintptr(unsafe.Pointer(&info)),
		unsafe.Sizeof(info),
	)
	if ok == 0 {
		_ = syscall.CloseHandle(syscall.Handle(job))
		return func() {}
	}
	curProc, _, _ := procGetCurrentProcess.Call()
	assigned, _, _ := procAssignProcessToJob.Call(job, curProc)
	if assigned == 0 {
		_ = syscall.CloseHandle(syscall.Handle(job))
		return func() {}
	}
	return func() {
		_ = syscall.CloseHandle(syscall.Handle(job))
	}
}

func isInteractiveConsole() bool {
	h, _, _ := procGetStdHandle.Call(stdInputHandle)
	if h == 0 || h == ^uintptr(0) {
		return false
	}
	var mode uint32
	ok, _, _ := procGetConsoleMode.Call(h, uintptr(unsafe.Pointer(&mode)))
	return ok != 0
}
