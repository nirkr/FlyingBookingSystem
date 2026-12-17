// Command server runs the REST and SSE API in front of Temporal.
package main

import (
	"context"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/nirkr/FlyingBookingSystem/backend/internal/api"
	"github.com/nirkr/FlyingBookingSystem/backend/internal/platform"
	"github.com/nirkr/FlyingBookingSystem/backend/internal/seed"
)

func main() {
	if err := run(); err != nil {
		slog.Error("server stopped", "error", err)
		os.Exit(1)
	}
}

func run() error {
	cfg, err := platform.LoadConfig()
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	c, err := platform.DialTemporal(ctx, cfg.TemporalHostPort)
	if err != nil {
		return err
	}
	defer c.Close()

	srv := api.NewServer(c, cfg.HoldDuration, seed.NewCatalog(time.Now()))
	// No WriteTimeout: SSE responses stay open; BaseContext ends them on shutdown.
	httpServer := &http.Server{
		Addr:              cfg.HTTPAddr,
		Handler:           srv.Routes(),
		ReadHeaderTimeout: 5 * time.Second,
		BaseContext:       func(net.Listener) context.Context { return ctx },
	}
	served := make(chan error, 1)
	go func() { served <- httpServer.ListenAndServe() }()
	slog.Info("server listening", "addr", cfg.HTTPAddr, "hold", cfg.HoldDuration)

	select {
	case err := <-served:
		return err
	case <-ctx.Done():
	}
	// ListenAndServe returns as soon as Shutdown starts, so wait on Shutdown to let requests drain.
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	return httpServer.Shutdown(shutdownCtx)
}
