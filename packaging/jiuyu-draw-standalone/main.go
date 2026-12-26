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
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

//go:embed all:web
var embeddedWeb embed.FS

var appVersion = "2026.12.08-wuwa63"

const maxDrawBodyBytes = 128 * 1024

type drawEventItem struct {
	Seq   int64           `json:"seq"`
	Event json.RawMessage `json:"event"`
}

type drawBucket struct {
	seq      int64
	eventSeq int64
	state    json.RawMessage
	event    json.RawMessage
	events   []drawEventItem
}

type drawStore struct {
	mu      sync.RWMutex
	buckets map[string]*drawBucket
	order   []string
}

type drawPostBody struct {
	Channel string          `json:"channel"`
	Group   string          `json:"group"`
	State   json.RawMessage `json:"state"`
	Event   json.RawMessage `json:"event"`
}

const maxDrawBuckets = 32
const maxDrawEvents = 32

func isValidChannelName(s string) bool {
	if len(s) < 1 || len(s) > 100 {
		return false
	}
	for i := 0; i < len(s); i++ {
		c := s[i]
		if !((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '_' || c == '-') {
			return false
		}
	}
	return true
}

func drawBucketKey(r *http.Request, body *drawPostBody) string {
	rawCh := ""
	rawGrp := ""
	if body != nil {
		rawCh = strings.TrimSpace(body.Channel)
		rawGrp = strings.TrimSpace(body.Group)
	}
	if rawCh == "" {
		rawCh = strings.TrimSpace(r.URL.Query().Get("channel"))
	}
	if rawGrp == "" {
		rawGrp = strings.TrimSpace(r.URL.Query().Get("group"))
	}
	if !isValidChannelName(rawCh) {
		rawCh = "default"
	}
	if rawGrp != "16" && rawGrp != "A" && rawGrp != "B" {
		rawGrp = "16"
	}
	return rawCh + "::" + rawGrp
}

func (s *drawStore) getOrCreate(key string) *drawBucket {
	if s.buckets == nil {
		s.buckets = make(map[string]*drawBucket)
	}
	if b, ok := s.buckets[key]; ok {
		return b
	}
	if len(s.buckets) >= maxDrawBuckets && len(s.order) > 0 {
		oldest := s.order[0]
		s.order = s.order[1:]
		delete(s.buckets, oldest)
	}
	b := &drawBucket{}
	s.buckets[key] = b
	s.order = append(s.order, key)
	return b
}

func isLoopbackHostHeader(rawHost string) bool {
	if rawHost == "" || strings.TrimSpace(rawHost) != rawHost {
		return false
	}
	host := rawHost
	if strings.Contains(rawHost, ":") {
		h, p, err := net.SplitHostPort(rawHost)
		if err != nil || p == "" {
			return false
		}
		portNum, err := strconv.Atoi(p)
		if err != nil || portNum < 1 || portNum > 65535 || strconv.Itoa(portNum) != p {
			return false
		}
		host = h
	}
	return host == "127.0.0.1" || host == "localhost"
}

func isLocalRequest(r *http.Request) bool {
	if len(r.Header.Values("Host")) > 1 {
		return false
	}
	sfs := r.Header.Get("Sec-Fetch-Site")
	if sfs != "" && sfs != "same-origin" && sfs != "none" {
		return false
	}
	if !isLoopbackHostHeader(r.Host) {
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
				bkey := drawBucketKey(r, nil)
				var afterSeq int64
				if rawAfter := strings.TrimSpace(r.URL.Query().Get("afterEventSeq")); rawAfter != "" {
					fmt.Sscanf(rawAfter, "%d", &afterSeq)
				}
				store.mu.RLock()
				b := store.buckets[bkey]
				var seq, evSeq int64
				var stateRaw, eventRaw json.RawMessage
				evs := make([]drawEventItem, 0)
				if b != nil {
					seq, evSeq = b.seq, b.eventSeq
					stateRaw, eventRaw = b.state, b.event
					for _, it := range b.events {
						if afterSeq <= 0 || it.Seq > afterSeq {
							evs = append(evs, it)
						}
					}
				}
				store.mu.RUnlock()
				resp := map[string]any{
					"seq":      seq,
					"eventSeq": evSeq,
					"state":    nil,
					"event":    nil,
					"events":   evs,
				}
				if len(stateRaw) > 0 {
					resp["state"] = stateRaw
				}
				if len(eventRaw) > 0 {
					resp["event"] = eventRaw
				}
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
				bkey := drawBucketKey(r, &body)
				store.mu.Lock()
				b := store.getOrCreate(bkey)
				if len(body.State) > 0 && string(body.State) != "null" {
					cp := make(json.RawMessage, len(body.State))
					copy(cp, body.State)
					b.state = cp
					b.seq++
				}
				if len(body.Event) > 0 && string(body.Event) != "null" {
					cp := make(json.RawMessage, len(body.Event))
					copy(cp, body.Event)
					b.event = cp
					b.eventSeq++
					b.events = append(b.events, drawEventItem{Seq: b.eventSeq, Event: cp})
					if len(b.events) > maxDrawEvents {
						b.events = append([]drawEventItem(nil), b.events[len(b.events)-maxDrawEvents:]...)
					}
				}
				seq, evSeq := b.seq, b.eventSeq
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

		switch cleanPath {
		case "/mqtt.min.js", "/sync-security.js", "/sync-config.js":
			w.Header().Set("Content-Type", "application/javascript; charset=utf-8")
			w.WriteHeader(http.StatusOK)
			if r.Method == http.MethodGet {
				_, _ = w.Write([]byte("/* standalone offline mode */\n"))
			}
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
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      15 * time.Second,
		IdleTimeout:       60 * time.Second,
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
