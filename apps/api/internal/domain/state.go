package domain

type EntityKind string

const (
	KindModel       EntityKind = "model"
	KindQuote       EntityKind = "quote"
	KindOrder       EntityKind = "order"
	KindPayment     EntityKind = "payment"
	KindRefund      EntityKind = "refund"
	KindJob         EntityKind = "job"
	KindAttempt     EntityKind = "attempt"
	KindShipment    EntityKind = "shipment"
	KindReservation EntityKind = "reservation"
)

type State string

const (
	ModelUploaded             State = "uploaded"
	ModelProcessing           State = "processing"
	ModelAwaitingConfirmation State = "awaiting_confirmation"
	ModelReady                State = "ready"
	ModelRejected             State = "rejected"
	ModelSuperseded           State = "superseded"
)

const (
	QuoteDraft           State = "draft"
	QuotePendingOperator State = "pending_operator"
	QuoteOffered         State = "offered"
	QuoteAccepted        State = "accepted"
	QuoteRejected        State = "rejected"
	QuoteExpired         State = "expired"
	QuoteSuperseded      State = "superseded"
)

const (
	OrderAwaitingPayment State = "awaiting_payment"
	OrderQueued          State = "queued"
	OrderInProduction    State = "in_production"
	OrderQualityControl  State = "quality_control"
	OrderReadyToShip     State = "ready_to_ship"
	OrderShipped         State = "shipped"
	OrderCompleted       State = "completed"
	OrderCancelled       State = "cancelled"
	OrderManualReview    State = "manual_review"
)

const (
	PaymentPending        State = "pending"
	PaymentSucceeded      State = "succeeded"
	PaymentFailed         State = "failed"
	PaymentCancelled      State = "cancelled"
	PaymentRequiresReview State = "requires_review"
)

const (
	RefundPending        State = "pending"
	RefundProcessing     State = "processing"
	RefundSucceeded      State = "succeeded"
	RefundFailed         State = "failed"
	RefundRequiresReview State = "requires_review"
)

const (
	JobQueued    State = "queued"
	JobAssigned  State = "assigned"
	JobPrinting  State = "printing"
	JobCompleted State = "completed"
	JobFailed    State = "failed"
	JobCancelled State = "cancelled"
)

const (
	AttemptCreated   State = "created"
	AttemptRunning   State = "running"
	AttemptSucceeded State = "succeeded"
	AttemptFailed    State = "failed"
	AttemptCancelled State = "cancelled"
)

const (
	ShipmentPending         State = "pending"
	ShipmentHandedToCarrier State = "handed_to_carrier"
	ShipmentInTransit       State = "in_transit"
	ShipmentDelivered       State = "delivered"
	ShipmentFailed          State = "failed"
	ShipmentReturned        State = "returned"
	ShipmentCancelled       State = "cancelled"
)

const (
	ReservationActive   State = "active"
	ReservationConsumed State = "consumed"
	ReservationReleased State = "released"
	ReservationExpired  State = "expired"
)

type Actor string

const (
	ActorSystem        Actor = "system"
	ActorCustomer      Actor = "customer"
	ActorOperator      Actor = "operator"
	ActorAdministrator Actor = "administrator"
	ActorWorker        Actor = "worker"
	ActorProvider      Actor = "provider"
)
