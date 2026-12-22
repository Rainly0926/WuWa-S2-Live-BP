package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"testing/fstest"
)

func TestDrawStandaloneHandlerSyncAndSecurity(t *testing.T) {
	assets := fstest.MapFS{
		"draw.html":             {Data: []byte("<!doctype html><title>抽签控制</title>")},
		"draw_obs.html":         {Data: []byte("<!doctype html><title>抽签OBS</title>")},
		"draw-sync.js":          {Data: []byte("/* draw sync */")},
		"images/crab-icon.webp": {Data: []byte("RIFFmockWEBP")},
		"guide.png":             {Data: []byte("\x89PNGmock")},
	}
	h := newDrawHandler(assets)

	// 1. Health endpoint
	req := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18975/api/health", nil)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("health expected 200, got %d", rec.Code)
	}

	// 2. Serve draw.html, draw_obs.html, scripts & sponsor logos
	for _, p := range []string{"/", "/draw.html", "/draw_obs.html", "/draw-sync.js", "/images/crab-icon.webp", "/guide.png"} {
		r := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18975"+p, nil)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != http.StatusOK {
			t.Fatalf("GET %s expected 200, got %d", p, w.Code)
		}
	}

	// 3. Cross-site and foreign host blocked
	bad := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18975/api/draw-state", nil)
	bad.Header.Set("Sec-Fetch-Site", "cross-site")
	bw := httptest.NewRecorder()
	h.ServeHTTP(bw, bad)
	if bw.Code != http.StatusForbidden {
		t.Fatalf("cross-site expected 403, got %d", bw.Code)
	}

	// 4. POST + GET /api/draw-state sync roundtrip
	payload := `{"state":{"title":"16强抽签","slots":[{"id":"1","name":"千狐"},null]},"event":{"type":"reveal","slotIdx":0}}`
	postReq := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:18975/api/draw-state", bytes.NewBufferString(payload))
	postReq.Header.Set("Content-Type", "application/json")
	pw := httptest.NewRecorder()
	h.ServeHTTP(pw, postReq)
	if pw.Code != http.StatusOK {
		t.Fatalf("POST /api/draw-state expected 200, got %d body=%s", pw.Code, pw.Body.String())
	}

	getReq := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18975/api/draw-state", nil)
	gw := httptest.NewRecorder()
	h.ServeHTTP(gw, getReq)
	if gw.Code != http.StatusOK {
		t.Fatalf("GET /api/draw-state expected 200, got %d", gw.Code)
	}
	var res struct {
		Seq      int64           `json:"seq"`
		EventSeq int64           `json:"eventSeq"`
		State    map[string]any  `json:"state"`
		Event    map[string]any  `json:"event"`
	}
	if err := json.Unmarshal(gw.Body.Bytes(), &res); err != nil {
		t.Fatalf("unmarshal response failed: %v", err)
	}
	if res.Seq != 1 || res.EventSeq != 1 || res.State["title"] != "16强抽签" || res.Event["type"] != "reveal" {
		t.Fatalf("unexpected draw-state response: %+v", res)
	}
}
