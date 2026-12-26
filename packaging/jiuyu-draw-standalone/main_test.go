package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"testing/fstest"
)

func makeTestAssets() fstest.MapFS {
	return fstest.MapFS{
		"draw.html":             {Data: []byte("<!doctype html><title>抽签控制</title>")},
		"draw_obs.html":         {Data: []byte("<!doctype html><title>抽签OBS</title>")},
		"draw-sync.js":          {Data: []byte("window.DrawSync={};")},
		"images/crab-icon.webp": {Data: []byte("RIFFwebp")},
		"guide.png":             {Data: []byte("\x89PNG")},
	}
}

func TestDrawStandaloneStaticRoutesAndDefaultRoundtrip(t *testing.T) {
	h := newDrawHandler(makeTestAssets())
	for _, p := range []string{"/", "/draw.html", "/draw_obs.html", "/draw-sync.js", "/mqtt.min.js", "/sync-security.js", "/sync-config.js", "/images/crab-icon.webp", "/guide.png"} {
		r := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18975"+p, nil)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != http.StatusOK {
			t.Fatalf("GET %s expected 200, got %d", p, w.Code)
		}
	}
	payload := `{"state":{"title":"16强抽签","slots":[{"id":"1","name":"千狐"},null]},"event":{"type":"reveal","slotIdx":0}}`
	postReq := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:18975/api/draw-state", bytes.NewBufferString(payload))
	postReq.Header.Set("Content-Type", "application/json")
	pw := httptest.NewRecorder()
	h.ServeHTTP(pw, postReq)
	if pw.Code != http.StatusOK {
		t.Fatalf("POST /api/draw-state expected 200, got %d", pw.Code)
	}
}

func TestIsLocalRequestSecurity(t *testing.T) {
	handler := newDrawHandler(makeTestAssets())

	validHosts := []string{"127.0.0.1:18975", "localhost:18975", "127.0.0.1", "localhost"}
	for _, h := range validHosts {
		req := httptest.NewRequest(http.MethodGet, "http://"+h+"/api/health", nil)
		req.Host = h
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("expected 200 for valid host %q, got %d", h, rec.Code)
		}
	}

	invalidCases := []struct {
		name    string
		host    string
		headers map[string][]string
	}{
		{name: "external domain", host: "evil.example.com"},
		{name: "port out of range", host: "127.0.0.1:70000"},
		{name: "zero port", host: "127.0.0.1:0"},
		{name: "non-numeric port", host: "127.0.0.1:abc"},
		{name: "double colon suffix", host: "127.0.0.1:18975:evil"},
		{name: "duplicate host header", host: "127.0.0.1:18975", headers: map[string][]string{"Host": {"127.0.0.1:18975", "evil.com"}}},
		{name: "cross-site sec-fetch-site", host: "127.0.0.1:18975", headers: map[string][]string{"Sec-Fetch-Site": {"cross-site"}}},
		{name: "mismatched origin", host: "127.0.0.1:18975", headers: map[string][]string{"Origin": {"http://evil.com"}}},
	}
	for _, tc := range invalidCases {
		req := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18975/api/health", nil)
		req.Host = tc.host
		for k, vals := range tc.headers {
			req.Header[k] = vals
		}
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusForbidden {
			t.Fatalf("case %s (%q): expected 403, got %d", tc.name, tc.host, rec.Code)
		}
	}
}

func TestDrawStateBucketingAndEventQueue(t *testing.T) {
	handler := newDrawHandler(makeTestAssets())

	postDraw := func(payload string) map[string]any {
		req := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:18975/api/draw-state", bytes.NewBufferString(payload))
		req.Host = "127.0.0.1:18975"
		req.Header.Set("Origin", "http://127.0.0.1:18975")
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("POST /api/draw-state failed: status=%d body=%s", rec.Code, rec.Body.String())
		}
		var out map[string]any
		if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
			t.Fatal(err)
		}
		return out
	}

	postDraw(`{"channel":"match_a","group":"16","state":{"slots":[{"name":"选手1"}]},"event":{"type":"draw","slot":0}}`)
	postDraw(`{"channel":"match_a","group":"16","state":{"slots":[{"name":"选手1"},{"name":"选手2"}]},"event":{"type":"draw","slot":1}}`)
	postDraw(`{"channel":"match_b","group":"16","state":{"slots":[{"name":"其他场次"}]}}`)

	// Query match_a afterEventSeq=1 -> should return only event #2
	req := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18975/api/draw-state?channel=match_a&group=16&afterEventSeq=1", nil)
	req.Host = "127.0.0.1:18975"
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/draw-state failed: %d", rec.Code)
	}
	var got struct {
		Seq      int64             `json:"seq"`
		EventSeq int64             `json:"eventSeq"`
		Events   []drawEventItem   `json:"events"`
		State    map[string]any    `json:"state"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if got.Seq != 2 || got.EventSeq != 2 || len(got.Events) != 1 || got.Events[0].Seq != 2 {
		t.Fatalf("unexpected event queue state: %+v", got)
	}

	// Default bucket remains isolated and empty
	reqDef := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18975/api/draw-state", nil)
	reqDef.Host = "127.0.0.1:18975"
	recDef := httptest.NewRecorder()
	handler.ServeHTTP(recDef, reqDef)
	var defOut map[string]any
	if err := json.Unmarshal(recDef.Body.Bytes(), &defOut); err != nil {
		t.Fatal(err)
	}
	if defOut["state"] != nil {
		t.Fatalf("expected default::16 state to remain nil, got %v", defOut["state"])
	}
}
