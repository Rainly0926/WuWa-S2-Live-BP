package main

import (
	"context"
	"embed"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path"
	"strings"
	"sync"
	"syscall"
	"time"
)

//go:embed all:web
var embeddedWeb embed.FS

var appVersion = "2026.12.08-wuwa63"

const maxDrawBodyBytes = 128 * 1024

type drawStore struct {
	mu       sync.RWMutex
	seq      int64
	eventSeq int64
	state    json.RawMessage
	event    json.RawMessage
}

type drawPostBody struct {
	State json.RawMessage `json:"state"`
	Event json.RawMessage `json:"event"`
}

func isLocalRequest(r *http.Request) bool {
	sfs := r.Header.Get("Sec-Fetch-Site")
	if sfs != "" && sfs != "same-origin" && sfs != "none" {
		return false
	}
	host := strings.Split(r.Host, ":")[0]
	if host != "127.0.0.1" && host != "localhost" {
		return false
	}
	origin := r.Header.Get("Origin")
	if origin != "" && origin != "http://"+r.Host && origin != "https://"+r.Host {
		return false
	}
	return true
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	body, err := json.Marshal(v)
	if err != nil {
		http.Error(w, "internal error", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(code)
	_, _ = w.Write(body)
}

func newDrawHandler(assets fs.FS) http.Handler {
	store := &drawStore{}
	allowedFiles := map[string]string{
		"/":                       "draw.html",
		"/draw.html":              "draw.html",
		"/draw_obs.html":          "draw_obs.html",
		"/draw-sync.js":           "draw-sync.js",
		"/images/crab-icon.webp":  "images/crab-icon.webp",
		"/guide.png":              "guide.png",
	}

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !isLocalRequest(r) {
			http.Error(w, "Forbidden", http.StatusForbidden)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Cross-Origin-Resource-Policy", "same-origin")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "SAMEORIGIN")

		cleanPath := path.Clean("/" + r.URL.Path)
		switch cleanPath {
		case "/api/health":
			if r.Method != http.MethodGet && r.Method != http.MethodHead {
				http.Error(w, "Method Not Allowed", http.StatusMethodNotAllowed)
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{
				"ok":      true,
				"service": "jiuyu-draw-standalone",
				"version": appVersion,
			})
			return
		case "/api/draw-state":
			if r.Method == http.MethodGet {
				store.mu.RLock()
				resp := map[string]any{
					"seq":      store.seq,
					"eventSeq": store.eventSeq,
					"state":    nil,
					"event":    nil,
				}
				if len(store.state) > 0 {
					resp["state"] = store.state
				}
				if len(store.event) > 0 {
					resp["event"] = store.event
				}
				store.mu.RUnlock()
				writeJSON(w, http.StatusOK, resp)
				return
			}
			if r.Method == http.MethodPost {
				raw, err := io.ReadAll(io.LimitReader(r.Body, maxDrawBodyBytes+1))
				if err != nil || len(raw) == 0 || len(raw) > maxDrawBodyBytes {
					writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid body size"})
					return
				}
				var body drawPostBody
				if err := json.Unmarshal(raw, &body); err != nil {
					writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid json"})
					return
				}
				store.mu.Lock()
				if len(body.State) > 0 && string(body.State) != "null" {
					cp := make(json.RawMessage, len(body.State))
					copy(cp, body.State)
					store.state = cp
					store.seq++
				}
				if len(body.Event) > 0 && string(body.Event) != "null" {
					cp := make(json.RawMessage, len(body.Event))
					copy(cp, body.Event)
					store.event = cp
					store.eventSeq++
				}
				seq, evSeq := store.seq, store.eventSeq
				store.mu.Unlock()
				writeJSON(w, http.StatusOK, map[string]any{"ok": true, "seq": seq, "eventSeq": evSeq})
				return
			}
			http.Error(w, "Method Not Allowed", http.StatusMethodNotAllowed)
			return
		}

		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			http.Error(w, "Method Not Allowed", http.StatusMethodNotAllowed)
			return
		}

		target, ok := allowedFiles[cleanPath]
		if !ok {
			http.NotFound(w, r)
			return
		}
		data, err := fs.ReadFile(assets, target)
		if err != nil {
			http.NotFound(w, r)
			return
		}
		if strings.HasSuffix(target, ".html") {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
		} else if strings.HasSuffix(target, ".js") {
			w.Header().Set("Content-Type", "application/javascript; charset=utf-8")
		} else if strings.HasSuffix(target, ".webp") {
			w.Header().Set("Content-Type", "image/webp")
		} else if strings.HasSuffix(target, ".png") {
			w.Header().Set("Content-Type", "image/png")
		}
		w.WriteHeader(http.StatusOK)
		if r.Method == http.MethodGet {
			_, _ = w.Write(data)
		}
	})
}

func listenPreferredPort(startPort, endPort int) (net.Listener, int, error) {
	for port := startPort; port <= endPort; port++ {
		ln, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", port))
		if err == nil {
			return ln, port, nil
		}
	}
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return nil, 0, err
	}
	return ln, ln.Addr().(*net.TCPAddr).Port, nil
}

func main() {
	initConsole("旧雨杯 S2 · 独立 16 强抽签应用")
	noOpen := flag.Bool("no-open", false, "仅启动服务不自动打开浏览器")
	portFlag := flag.Int("port", 0, "指定固定监听端口（默认 18975–18985 自动选择）")
	flag.Parse()

	sub, err := fs.Sub(embeddedWeb, "web")
	if err != nil {
		fmt.Fprintf(os.Stderr, "加载内置抽签页面失败: %v\n", err)
		os.Exit(1)
	}

	var ln net.Listener
	var port int
	if *portFlag > 0 {
		ln, err = net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", *portFlag))
		port = *portFlag
	} else {
		ln, port, err = listenPreferredPort(18975, 18985)
	}
	if err != nil {
		fmt.Fprintf(os.Stderr, "启动本机抽签服务失败: %v\n", err)
		os.Exit(1)
	}

	srv := &http.Server{
		Handler:           newDrawHandler(sub),
		ReadHeaderTimeout: 10 * time.Second,
	}

	ctrlURL := fmt.Sprintf("http://127.0.0.1:%d/draw.html", port)
	obsURL := fmt.Sprintf("http://127.0.0.1:%d/draw_obs.html", port)

	fmt.Println("====================================================")
	fmt.Printf("旧雨杯 S2 · 独立 16 强抽签应用（版本 %s）\n", appVersion)
	fmt.Println("====================================================")
	fmt.Println("抽签控制台：" + ctrlURL)
	fmt.Println("OBS 播出页：" + obsURL + "  （OBS 浏览器源 1920×1080 直接粘贴）")
	fmt.Println("----------------------------------------------------")
	fmt.Println("抽签期间请保持本窗口开启；关闭窗口即停止服务。")

	go func() {
		if err := srv.Serve(ln); err != nil && err != http.ErrServerClosed {
			fmt.Fprintf(os.Stderr, "服务异常退出: %v\n", err)
		}
	}()

	if !*noOpen {
		time.Sleep(180 * time.Millisecond)
		openBrowser(ctrlURL)
	}

	sigCh := make(chan os.Signal, 2)
	signal.Notify(sigCh, os.Interrupt, syscall.SIGTERM)
	<-sigCh
	fmt.Println("\n正在关闭独立抽签服务...")
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	_ = srv.Shutdown(ctx)
}
