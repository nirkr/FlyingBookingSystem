package api

import (
	"net/http"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"github.com/nirkr/FlyingBookingSystem/server/internal/booking"
)

func TestHoldFor(t *testing.T) {
	s := &Server{hold: 15 * time.Minute}
	tests := []struct {
		name    string
		seconds int
		want    time.Duration
	}{
		{"default when unset", 0, 15 * time.Minute},
		{"shorter hold for the Lab", 20, 20 * time.Second},
		{"never below 5 s", 1, 5 * time.Second},
		{"never above the configured hold", 3600, 15 * time.Minute},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			require.Equal(t, tt.want, s.holdFor(tt.seconds))
		})
	}
}

func TestFinishedOrderError(t *testing.T) {
	tests := []struct {
		status booking.OrderStatus
		want   int
	}{
		{booking.OrderExpired, http.StatusGone},
		{booking.OrderConfirmed, http.StatusConflict},
		{booking.OrderPaymentFailed, http.StatusConflict},
		{booking.OrderCancelled, http.StatusConflict},
	}
	for _, tt := range tests {
		t.Run(string(tt.status), func(t *testing.T) {
			got, _ := toErrorBody(finishedOrderError(tt.status))
			require.Equal(t, tt.want, got)
		})
	}
}
