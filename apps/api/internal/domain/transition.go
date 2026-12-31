package domain

import (
	"errors"
	"strings"
)

var (
	ErrInvalidTransition = errors.New("invalid state transition")
	ErrForbiddenActor    = errors.New("actor cannot perform state transition")
	ErrReasonRequired    = errors.New("transition reason is required")
)

type transitionKey struct {
	kind EntityKind
	from State
	to   State
}

type transitionRule struct {
	actors         []Actor
	reasonRequired bool
}

var transitionRules = map[transitionKey]transitionRule{
	{KindModel, ModelUploaded, ModelProcessing}:                {actors: workers()},
	{KindModel, ModelProcessing, ModelAwaitingConfirmation}:    {actors: workers()},
	{KindModel, ModelAwaitingConfirmation, ModelReady}:         {actors: customers()},
	{KindModel, ModelProcessing, ModelRejected}:                {actors: workers()},
	{KindModel, ModelReady, ModelSuperseded}:                   {actors: customers()},
	{KindModel, ModelAwaitingConfirmation, ModelSuperseded}:    {actors: customers()},
	{KindQuote, QuoteDraft, QuotePendingOperator}:              {actors: customers()},
	{KindQuote, QuotePendingOperator, QuoteOffered}:            {actors: operators()},
	{KindQuote, QuotePendingOperator, QuoteSuperseded}:         {actors: operators()},
	{KindQuote, QuoteOffered, QuoteAccepted}:                   {actors: customers()},
	{KindQuote, QuoteOffered, QuoteRejected}:                   {actors: customers()},
	{KindQuote, QuoteOffered, QuoteExpired}:                    {actors: system()},
	{KindQuote, QuoteOffered, QuoteSuperseded}:                 {actors: operators()},
	{KindOrder, OrderAwaitingPayment, OrderQueued}:             {actors: system()},
	{KindOrder, OrderAwaitingPayment, OrderCancelled}:          {actors: customersAndOperators(), reasonRequired: true},
	{KindOrder, OrderAwaitingPayment, OrderManualReview}:       {actors: system()},
	{KindOrder, OrderQueued, OrderInProduction}:                {actors: operators()},
	{KindOrder, OrderQueued, OrderCancelled}:                   {actors: customersAndOperators(), reasonRequired: true},
	{KindOrder, OrderQueued, OrderManualReview}:                {actors: system()},
	{KindOrder, OrderInProduction, OrderQualityControl}:        {actors: operators()},
	{KindOrder, OrderQualityControl, OrderReadyToShip}:         {actors: operators()},
	{KindOrder, OrderReadyToShip, OrderCompleted}:              {actors: system()},
	{KindOrder, OrderReadyToShip, OrderShipped}:                {actors: operators()},
	{KindOrder, OrderShipped, OrderCompleted}:                  {actors: operatorsAndProviders()},
	{KindOrder, OrderManualReview, OrderQueued}:                {actors: operators()},
	{KindOrder, OrderManualReview, OrderCancelled}:             {actors: operators(), reasonRequired: true},
	{KindPayment, PaymentPending, PaymentSucceeded}:            {actors: providers()},
	{KindPayment, PaymentPending, PaymentFailed}:               {actors: providers()},
	{KindPayment, PaymentPending, PaymentCancelled}:            {actors: providers()},
	{KindPayment, PaymentPending, PaymentRequiresReview}:       {actors: systemAndProviders()},
	{KindPayment, PaymentSucceeded, PaymentRequiresReview}:     {actors: systemAndProviders()},
	{KindPayment, PaymentRequiresReview, PaymentSucceeded}:     {actors: operators()},
	{KindRefund, RefundPending, RefundProcessing}:              {actors: system()},
	{KindRefund, RefundProcessing, RefundSucceeded}:            {actors: providers()},
	{KindRefund, RefundProcessing, RefundFailed}:               {actors: providers()},
	{KindRefund, RefundProcessing, RefundRequiresReview}:       {actors: systemAndProviders()},
	{KindRefund, RefundRequiresReview, RefundProcessing}:       {actors: operators()},
	{KindRefund, RefundRequiresReview, RefundSucceeded}:        {actors: operatorsAndProviders()},
	{KindJob, JobQueued, JobAssigned}:                          {actors: operators()},
	{KindJob, JobQueued, JobCancelled}:                         {actors: operators(), reasonRequired: true},
	{KindJob, JobAssigned, JobPrinting}:                        {actors: operators()},
	{KindJob, JobAssigned, JobCancelled}:                       {actors: operators(), reasonRequired: true},
	{KindJob, JobPrinting, JobCompleted}:                       {actors: operators()},
	{KindJob, JobPrinting, JobFailed}:                          {actors: operators(), reasonRequired: true},
	{KindJob, JobPrinting, JobCancelled}:                       {actors: operators(), reasonRequired: true},
	{KindAttempt, AttemptCreated, AttemptRunning}:              {actors: operators()},
	{KindAttempt, AttemptCreated, AttemptCancelled}:            {actors: operators(), reasonRequired: true},
	{KindAttempt, AttemptRunning, AttemptSucceeded}:            {actors: operators()},
	{KindAttempt, AttemptRunning, AttemptFailed}:               {actors: operators(), reasonRequired: true},
	{KindAttempt, AttemptRunning, AttemptCancelled}:            {actors: operators(), reasonRequired: true},
	{KindShipment, ShipmentPending, ShipmentHandedToCarrier}:   {actors: operatorsAndProviders()},
	{KindShipment, ShipmentPending, ShipmentCancelled}:         {actors: operators(), reasonRequired: true},
	{KindShipment, ShipmentHandedToCarrier, ShipmentInTransit}: {actors: operatorsAndProviders()},
	{KindShipment, ShipmentHandedToCarrier, ShipmentCancelled}: {actors: operators(), reasonRequired: true},
	{KindShipment, ShipmentInTransit, ShipmentDelivered}:       {actors: operatorsAndProviders()},
	{KindShipment, ShipmentInTransit, ShipmentFailed}:          {actors: operatorsAndProviders(), reasonRequired: true},
	{KindShipment, ShipmentInTransit, ShipmentReturned}:        {actors: operatorsAndProviders(), reasonRequired: true},
	{KindReservation, ReservationActive, ReservationConsumed}:  {actors: system()},
	{KindReservation, ReservationActive, ReservationReleased}:  {actors: operatorsAndSystem()},
	{KindReservation, ReservationActive, ReservationExpired}:   {actors: system()},
}

func ValidateTransition(kind EntityKind, actor Actor, from, to State, reason string) error {
	rule, ok := transitionRules[transitionKey{kind: kind, from: from, to: to}]
	if !ok {
		return ErrInvalidTransition
	}
	if !actorAllowed(rule.actors, actor) {
		return ErrForbiddenActor
	}
	if rule.reasonRequired && strings.TrimSpace(reason) == "" {
		return ErrReasonRequired
	}
	return nil
}

func actorAllowed(allowed []Actor, actor Actor) bool {
	for _, candidate := range allowed {
		if candidate == actor {
			return true
		}
	}
	return false
}

func system() []Actor    { return []Actor{ActorSystem} }
func customers() []Actor { return []Actor{ActorCustomer} }
func workers() []Actor   { return []Actor{ActorWorker} }
func providers() []Actor { return []Actor{ActorProvider} }
func operators() []Actor { return []Actor{ActorOperator, ActorAdministrator} }
func customersAndOperators() []Actor {
	return []Actor{ActorCustomer, ActorOperator, ActorAdministrator}
}
func operatorsAndProviders() []Actor {
	return []Actor{ActorOperator, ActorAdministrator, ActorProvider}
}
func systemAndProviders() []Actor { return []Actor{ActorSystem, ActorProvider} }
func operatorsAndSystem() []Actor { return []Actor{ActorOperator, ActorAdministrator, ActorSystem} }
