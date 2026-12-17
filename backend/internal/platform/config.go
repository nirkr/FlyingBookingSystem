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
	hold, err := envParse("HOLD_DURATION", 15*time.Minute, time.ParseDuration)
	if err != nil {
		return Config{}, err
	}
	latency, err := envParse("PAYMENT_LATENCY", time.Second, time.ParseDuration)
	if err != nil {
		return Config{}, err
	}
	rate, err := envParse("PAYMENT_FAILURE_RATE", 0.15, parseFloat)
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

// envParse parses key with parse, or returns fallback when it is unset.
func envParse[T any](key string, fallback T, parse func(string) (T, error)) (T, error) {
	v := envString(key, "")
	if v == "" {
		return fallback, nil
	}
	out, err := parse(v)
	if err != nil {
		return out, fmt.Errorf("%s: %w", key, err)
	}
	return out, nil
}

func parseFloat(s string) (float64, error) { return strconv.ParseFloat(s, 64) }
