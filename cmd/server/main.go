// Command server runs the REST and SSE API in front of Temporal.
package main

import (
	"context"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/nirkr/FlyingBookingSystem/internal/api"
	"github.com/nirkr/FlyingBookingSystem/internal/platform"
	"github.com/nirkr/FlyingBookingSystem/internal/seed"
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

	dialCtx, cancel := context.WithTimeout(ctx, time.Minute)
	defer cancel()
	c, err := platform.DialTemporal(dialCtx, cfg.TemporalHostPort)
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
	go shutdownOnDone(ctx, httpServer)

	slog.Info("server listening", "addr", cfg.HTTPAddr, "hold", cfg.HoldDuration)
	if err := httpServer.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}

func shutdownOnDone(ctx context.Context, s *http.Server) {
	<-ctx.Done()
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := s.Shutdown(shutdownCtx); err != nil {
		slog.Error("shutdown", "error", err)
	}
}
