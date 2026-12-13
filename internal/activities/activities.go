// Package activities holds the side-effecting work the workflows schedule.
package activities

import (
	"math/rand/v2"
	"time"

	"go.temporal.io/sdk/client"
)

// Activities is registered as one struct so every method shares the client and payment settings.
type Activities struct {
	Client         client.Client
	FailureRate    float64
	PaymentLatency time.Duration
	Roll           func() float64
}

func (a *Activities) roll() float64 {
	if a.Roll == nil {
		return rand.Float64()
	}
	return a.Roll()
}
