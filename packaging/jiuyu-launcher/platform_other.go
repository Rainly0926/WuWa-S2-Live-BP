//go:build !windows

package main

func initConsole(title string) {}

func attachProcessTreeGuard() func() {
	return func() {}
}

func isInteractiveConsole() bool {
	return false
}
