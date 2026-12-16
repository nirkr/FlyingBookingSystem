package platform

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"go.temporal.io/sdk/client"
	"go.temporal.io/sdk/log"
)

const (
	dialRetry   = 2 * time.Second
	dialTimeout = time.Minute
)

// DialTemporal connects to Temporal, retrying for up to a minute so containers can start in any order.
func DialTemporal(ctx context.Context, hostPort string) (client.Client, error) {
	ctx, cancel := context.WithTimeout(ctx, dialTimeout)
	defer cancel()
	opts := client.Options{HostPort: hostPort, Logger: log.NewStructuredLogger(slog.Default())}
	for {
		c, err := client.DialContext(ctx, opts)
		if err == nil {
			return c, nil
		}
		slog.Warn("temporal not reachable yet", "hostPort", hostPort, "error", err)
		select {
		case <-ctx.Done():
			return nil, fmt.Errorf("dial temporal %s: %w", hostPort, err)
		case <-time.After(dialRetry):
		}
	}
}
