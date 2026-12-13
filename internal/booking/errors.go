package booking

import (
	"errors"
	"fmt"

	"go.temporal.io/sdk/temporal"
)

// ApplicationError types; the API maps each one to an HTTP status.
const (
	ErrTypeSeatsTaken     = "SeatsTaken"
	ErrTypeUnknownSeat    = "UnknownSeat"
	ErrTypeHoldExpired    = "HoldExpired"
	ErrTypeInvalidCode    = "InvalidCode"
	ErrTypeInvalidState   = "InvalidState"
	ErrTypeInvalidRequest = "InvalidRequest"
	ErrTypePaymentFailed  = "PaymentDeclined"
)

// NewError builds a non-retryable ApplicationError of the given type.
func NewError(errType, format string, args ...any) error {
	return temporal.NewNonRetryableApplicationError(fmt.Sprintf(format, args...), errType, nil)
}

// NewSeatsTakenError carries the taken seats as details so clients can highlight them.
func NewSeatsTakenError(taken []SeatID) error {
	return temporal.NewNonRetryableApplicationError(fmt.Sprintf("seats already taken: %v", taken), ErrTypeSeatsTaken, nil, taken)
}

// ErrorType returns the ApplicationError type anywhere in err's chain.
func ErrorType(err error) (string, bool) {
	var appErr *temporal.ApplicationError
	if !errors.As(err, &appErr) {
		return "", false
	}
	return appErr.Type(), true
}

// TakenSeats extracts the seat list from a SeatsTaken error.
func TakenSeats(err error) ([]SeatID, bool) {
	var appErr *temporal.ApplicationError
	if !errors.As(err, &appErr) || appErr.Type() != ErrTypeSeatsTaken || !appErr.HasDetails() {
		return nil, false
	}
	var taken []SeatID
	if err := appErr.Details(&taken); err != nil {
		return nil, false
	}
	return taken, true
}

// AsBusinessError rebuilds a typed booking error found anywhere in err's chain, dropping activity/update wrappers.
func AsBusinessError(err error) (error, bool) {
	if taken, ok := TakenSeats(err); ok {
		return NewSeatsTakenError(taken), true
	}
	var appErr *temporal.ApplicationError
	if !errors.As(err, &appErr) {
		return nil, false
	}
	return NewError(appErr.Type(), "%s", appErr.Message()), true
}
