// Command worker runs the booking workflows and activities.
package main

import (
	"context"
	"log/slog"
	"os"
	"os/signal"
	"syscall"
	"time"

	"go.temporal.io/sdk/worker"

	"github.com/nirkr/FlyingBookingSystem/internal/activities"
	"github.com/nirkr/FlyingBookingSystem/internal/booking"
	"github.com/nirkr/FlyingBookingSystem/internal/platform"
	"github.com/nirkr/FlyingBookingSystem/internal/workflows"
)

func main() {
	if err := run(); err != nil {
		slog.Error("worker stopped", "error", err)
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

	w := worker.New(c, booking.TaskQueue, worker.Options{})
	w.RegisterWorkflow(workflows.FlightWorkflow)
	w.RegisterWorkflow(workflows.OrderWorkflow)
	w.RegisterActivity(&activities.Activities{Client: c, FailureRate: cfg.PaymentFailureRate, PaymentLatency: cfg.PaymentLatency})
	slog.Info("worker started", "taskQueue", booking.TaskQueue, "failureRate", cfg.PaymentFailureRate)
	return w.Run(doneChan(ctx))
}

// doneChan adapts ctx to the interrupt channel worker.Run expects.
func doneChan(ctx context.Context) <-chan any {
	ch := make(chan any)
	context.AfterFunc(ctx, func() { close(ch) })
	return ch
}
