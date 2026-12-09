//go:build windows && amd64

package main

import "unsafe"

// Compile-time ABI guard: JOBOBJECT_EXTENDED_LIMIT_INFORMATION is exactly 144 bytes on Win64.
var _ [144]byte = [unsafe.Sizeof(jobObjectExtendedLimitInfo{})]byte{}
