package domain

import (
	"errors"
	"testing"
)

func TestValidateTransitionAllowed(t *testing.T) {
	tests := []struct {
		name   string
		kind   EntityKind
		actor  Actor
		from   State
		to     State
		reason string
	}{
		{name: "model starts processing", kind: KindModel, actor: ActorWorker, from: ModelUploaded, to: ModelProcessing},
		{name: "model awaits confirmation", kind: KindModel, actor: ActorWorker, from: ModelProcessing, to: ModelAwaitingConfirmation},
		{name: "model is confirmed", kind: KindModel, actor: ActorCustomer, from: ModelAwaitingConfirmation, to: ModelReady},
		{name: "model is rejected", kind: KindModel, actor: ActorWorker, from: ModelProcessing, to: ModelRejected},
		{name: "model is superseded", kind: KindModel, actor: ActorCustomer, from: ModelReady, to: ModelSuperseded},
		{name: "quote is submitted", kind: KindQuote, actor: ActorCustomer, from: QuoteDraft, to: QuotePendingOperator},
		{name: "quote is offered", kind: KindQuote, actor: ActorOperator, from: QuotePendingOperator, to: QuoteOffered},
		{name: "administrator offers quote", kind: KindQuote, actor: ActorAdministrator, from: QuotePendingOperator, to: QuoteOffered},
		{name: "customer accepts quote", kind: KindQuote, actor: ActorCustomer, from: QuoteOffered, to: QuoteAccepted},
		{name: "customer rejects quote", kind: KindQuote, actor: ActorCustomer, from: QuoteOffered, to: QuoteRejected},
		{name: "quote expires", kind: KindQuote, actor: ActorSystem, from: QuoteOffered, to: QuoteExpired},
		{name: "quote is superseded", kind: KindQuote, actor: ActorOperator, from: QuoteOffered, to: QuoteSuperseded},
		{name: "payment queues order", kind: KindOrder, actor: ActorSystem, from: OrderAwaitingPayment, to: OrderQueued},
		{name: "customer cancels unpaid order", kind: KindOrder, actor: ActorCustomer, from: OrderAwaitingPayment, to: OrderCancelled, reason: "changed my mind"},
		{name: "operator cancels queued order", kind: KindOrder, actor: ActorOperator, from: OrderQueued, to: OrderCancelled, reason: "customer request"},
		{name: "production starts", kind: KindOrder, actor: ActorOperator, from: OrderQueued, to: OrderInProduction},
		{name: "quality control starts", kind: KindOrder, actor: ActorOperator, from: OrderInProduction, to: OrderQualityControl},
		{name: "order is ready to ship", kind: KindOrder, actor: ActorOperator, from: OrderQualityControl, to: OrderReadyToShip},
		{name: "confirmed pickup completes order", kind: KindOrder, actor: ActorSystem, from: OrderReadyToShip, to: OrderCompleted},
		{name: "order ships", kind: KindOrder, actor: ActorOperator, from: OrderReadyToShip, to: OrderShipped},
		{name: "delivery completes order", kind: KindOrder, actor: ActorProvider, from: OrderShipped, to: OrderCompleted},
		{name: "late payment requires review", kind: KindOrder, actor: ActorSystem, from: OrderAwaitingPayment, to: OrderManualReview},
		{name: "operator resolves late payment", kind: KindOrder, actor: ActorOperator, from: OrderManualReview, to: OrderQueued},
		{name: "payment succeeds", kind: KindPayment, actor: ActorProvider, from: PaymentPending, to: PaymentSucceeded},
		{name: "payment fails", kind: KindPayment, actor: ActorProvider, from: PaymentPending, to: PaymentFailed},
		{name: "payment is cancelled", kind: KindPayment, actor: ActorProvider, from: PaymentPending, to: PaymentCancelled},
		{name: "payment mismatch requires review", kind: KindPayment, actor: ActorSystem, from: PaymentPending, to: PaymentRequiresReview},
		{name: "operator reconciles payment", kind: KindPayment, actor: ActorOperator, from: PaymentRequiresReview, to: PaymentSucceeded},
		{name: "refund starts", kind: KindRefund, actor: ActorSystem, from: RefundPending, to: RefundProcessing},
		{name: "refund succeeds", kind: KindRefund, actor: ActorProvider, from: RefundProcessing, to: RefundSucceeded},
		{name: "refund fails", kind: KindRefund, actor: ActorProvider, from: RefundProcessing, to: RefundFailed},
		{name: "unknown refund requires review", kind: KindRefund, actor: ActorSystem, from: RefundProcessing, to: RefundRequiresReview},
		{name: "operator retries reviewed refund", kind: KindRefund, actor: ActorOperator, from: RefundRequiresReview, to: RefundProcessing},
		{name: "job is assigned", kind: KindJob, actor: ActorOperator, from: JobQueued, to: JobAssigned},
		{name: "job starts printing", kind: KindJob, actor: ActorOperator, from: JobAssigned, to: JobPrinting},
		{name: "job completes", kind: KindJob, actor: ActorOperator, from: JobPrinting, to: JobCompleted},
		{name: "job fails with reason", kind: KindJob, actor: ActorOperator, from: JobPrinting, to: JobFailed, reason: "printer fault"},
		{name: "attempt starts", kind: KindAttempt, actor: ActorOperator, from: AttemptCreated, to: AttemptRunning},
		{name: "attempt succeeds", kind: KindAttempt, actor: ActorOperator, from: AttemptRunning, to: AttemptSucceeded},
		{name: "attempt fails with reason", kind: KindAttempt, actor: ActorOperator, from: AttemptRunning, to: AttemptFailed, reason: "print detached"},
		{name: "shipment is handed over", kind: KindShipment, actor: ActorOperator, from: ShipmentPending, to: ShipmentHandedToCarrier},
		{name: "shipment is in transit", kind: KindShipment, actor: ActorProvider, from: ShipmentHandedToCarrier, to: ShipmentInTransit},
		{name: "shipment is delivered", kind: KindShipment, actor: ActorProvider, from: ShipmentInTransit, to: ShipmentDelivered},
		{name: "shipment fails with reason", kind: KindShipment, actor: ActorProvider, from: ShipmentInTransit, to: ShipmentFailed, reason: "damaged"},
		{name: "shipment is returned", kind: KindShipment, actor: ActorProvider, from: ShipmentInTransit, to: ShipmentReturned, reason: "recipient unavailable"},
		{name: "reservation is consumed", kind: KindReservation, actor: ActorSystem, from: ReservationActive, to: ReservationConsumed},
		{name: "reservation is released", kind: KindReservation, actor: ActorOperator, from: ReservationActive, to: ReservationReleased},
		{name: "reservation expires", kind: KindReservation, actor: ActorSystem, from: ReservationActive, to: ReservationExpired},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if err := ValidateTransition(tt.kind, tt.actor, tt.from, tt.to, tt.reason); err != nil {
				t.Fatalf("ValidateTransition() error = %v", err)
			}
		})
	}
}

func TestValidateTransitionErrors(t *testing.T) {
	tests := []struct {
		name   string
		kind   EntityKind
		actor  Actor
		from   State
		to     State
		reason string
		want   error
	}{
		{name: "worker cannot accept quote", kind: KindQuote, actor: ActorWorker, from: QuoteOffered, to: QuoteAccepted, want: ErrForbiddenActor},
		{name: "operator cannot queue paid order", kind: KindOrder, actor: ActorOperator, from: OrderAwaitingPayment, to: OrderQueued, want: ErrForbiddenActor},
		{name: "customer cannot deliver shipment", kind: KindShipment, actor: ActorCustomer, from: ShipmentInTransit, to: ShipmentDelivered, want: ErrForbiddenActor},
		{name: "job cancellation requires reason", kind: KindJob, actor: ActorOperator, from: JobPrinting, to: JobCancelled, reason: "  ", want: ErrReasonRequired},
		{name: "attempt failure requires reason", kind: KindAttempt, actor: ActorOperator, from: AttemptRunning, to: AttemptFailed, want: ErrReasonRequired},
		{name: "order cancellation requires reason", kind: KindOrder, actor: ActorCustomer, from: OrderAwaitingPayment, to: OrderCancelled, want: ErrReasonRequired},
		{name: "payment success cannot repeat", kind: KindPayment, actor: ActorProvider, from: PaymentSucceeded, to: PaymentSucceeded, want: ErrInvalidTransition},
		{name: "production cannot skip queue", kind: KindOrder, actor: ActorOperator, from: OrderAwaitingPayment, to: OrderInProduction, want: ErrInvalidTransition},
		{name: "unknown entity", kind: EntityKind("unknown"), actor: ActorSystem, from: OrderQueued, to: OrderInProduction, want: ErrInvalidTransition},
		{name: "unknown state", kind: KindOrder, actor: ActorOperator, from: State("unknown"), to: OrderInProduction, want: ErrInvalidTransition},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := ValidateTransition(tt.kind, tt.actor, tt.from, tt.to, tt.reason)
			if !errors.Is(err, tt.want) {
				t.Fatalf("ValidateTransition() error = %v, want %v", err, tt.want)
			}
		})
	}
}
