// Package platform loads configuration and connects to Temporal for both binaries.
package platform

import (
	"fmt"
	"os"
	"strconv"
	"time"
)

type Config struct {
	TemporalHostPort   string
	HTTPAddr           string
	HoldDuration       time.Duration
	PaymentFailureRate float64
	PaymentLatency     time.Duration
}

// LoadConfig reads the environment, falling back to the spec's defaults.
func LoadConfig() (Config, error) {
	hold, err := envDuration("HOLD_DURATION", 15*time.Minute)
	if err != nil {
		return Config{}, err
	}
	latency, err := envDuration("PAYMENT_LATENCY", time.Second)
	if err != nil {
		return Config{}, err
	}
	rate, err := envFloat("PAYMENT_FAILURE_RATE", 0.15)
	if err != nil {
		return Config{}, err
	}
	return Config{
		TemporalHostPort:   envString("TEMPORAL_HOSTPORT", "localhost:7233"),
		HTTPAddr:           envString("HTTP_ADDR", ":8081"),
		HoldDuration:       hold,
		PaymentFailureRate: rate,
		PaymentLatency:     latency,
	}, nil
}

func envString(key, fallback string) string {
	if v, ok := os.LookupEnv(key); ok && v != "" {
		return v
	}
	return fallback
}

func envDuration(key string, fallback time.Duration) (time.Duration, error) {
	v := envString(key, "")
	if v == "" {
		return fallback, nil
	}
	d, err := time.ParseDuration(v)
	if err != nil {
		return 0, fmt.Errorf("%s: %w", key, err)
	}
	return d, nil
}

func envFloat(key string, fallback float64) (float64, error) {
	v := envString(key, "")
	if v == "" {
		return fallback, nil
	}
	f, err := strconv.ParseFloat(v, 64)
	if err != nil {
		return 0, fmt.Errorf("%s: %w", key, err)
	}
	return f, nil
}
