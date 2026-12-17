package api

import (
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"

	"go.temporal.io/api/serviceerror"
	"go.temporal.io/sdk/temporal"

	"github.com/nirkr/FlyingBookingSystem/backend/internal/booking"
)

var statusByType = map[string]int{
	booking.ErrTypeSeatsTaken:     http.StatusConflict,
	booking.ErrTypeInvalidState:   http.StatusConflict,
	booking.ErrTypeHoldExpired:    http.StatusGone,
	booking.ErrTypeUnknownSeat:    http.StatusBadRequest,
	booking.ErrTypeInvalidCode:    http.StatusBadRequest,
	booking.ErrTypeInvalidRequest: http.StatusBadRequest,
}

type errorBody struct {
	Error string           `json:"error"`
	Type  string           `json:"type,omitempty"`
	Taken []booking.SeatID `json:"taken,omitempty"`
}

// toErrorBody turns a Temporal or booking error into an HTTP status and a user-facing message.
func toErrorBody(err error) (int, errorBody) {
	if bizErr, ok := booking.AsBusinessError(err); ok {
		errType, _ := booking.ErrorType(bizErr)
		if status, known := statusByType[errType]; known {
			taken, _ := booking.TakenSeats(bizErr)
			return status, errorBody{Error: errorMessage(bizErr), Type: errType, Taken: taken}
		}
	}
	var notFound *serviceerror.NotFound
	if errors.As(err, &notFound) {
		return http.StatusNotFound, errorBody{Error: "not found or already finished"}
	}
	slog.Error("request failed", "error", err)
	return http.StatusInternalServerError, errorBody{Error: "internal error"}
}

// isTransient reports errors worth retrying: neither a booking answer nor a missing workflow.
func isTransient(err error) bool {
	_, business := booking.AsBusinessError(err)
	_, notFound := errors.AsType[*serviceerror.NotFound](err)
	return !business && !notFound
}

func writeError(w http.ResponseWriter, err error) {
	status, body := toErrorBody(err)
	writeJSON(w, status, body)
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(v); err != nil {
		slog.Warn("write response", "error", err)
	}
}

// errorMessage strips Temporal's wrapper text, leaving the booking message.
func errorMessage(err error) string {
	if appErr, ok := errors.AsType[*temporal.ApplicationError](err); ok {
		return appErr.Message()
	}
	return err.Error()
}
