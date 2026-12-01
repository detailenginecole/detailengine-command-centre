"use client";

import Image from "next/image";
import { parseContractTerms } from "../lib/contract-terms";
import Script from "next/script";
import { type FormEvent, useEffect, useRef, useState } from "react";
import styles from "./start.module.css";

type PaymentMode = "embedded" | "hosted";
type EditableAmount = "setup" | "retainer" | "budget";

type CheckoutResult = {
  checkout_client_secret?: string;
  checkout_url?: string;
  setup_intent_id: string;
  reused?: boolean;
};

type FormState = {
  businessName: string;
  fullName: string;
  email: string;
  entityType: string;
  jurisdiction: string;
  opportunityGoal: string;
  dailyBudget: string;
};

type EmbeddedCheckout = {
  mount: (target: HTMLElement) => void;
  destroy: () => void;
};

type StripeInstance = {
  initEmbeddedCheckout: (options: {
    clientSecret: string;
    onComplete?: () => void;
  }) => Promise<EmbeddedCheckout>;
};

declare global {
  interface Window {
    Stripe?: (publishableKey: string) => StripeInstance;
  }
}

const initialForm: FormState = {
  businessName: "",
  fullName: "",
  email: "",
  entityType: "", jurisdiction: "", opportunityGoal: "", dailyBudget: "",
};

const previewCheckoutUrl =
  "https://checkout.stripe.com/c/pay/cs_live_detailengine_preview";
const defaultSetupFeeCad = 1000;

function formatSetupFee(amountCad: number) {
  return "$" + amountCad.toLocaleString("en-CA");
}

function formatAdSpend(amountUsd: number) {
  return "$" + amountUsd.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

export function SalesStartClient({
  proposal, presentations = [],
  staffName,
  staffEmail,
  stripePublishableKey = "",
  previewMode = false,
}: {
  proposal?: {name:string;setup:number;management:number;daily:number;goal:number};
  presentations?: {client_id:string;title:string}[];
  staffName: string;
  staffEmail: string;
  stripePublishableKey?: string;
  previewMode?: boolean;
}) {
  const [form, setForm] = useState<FormState>(proposal ? {...initialForm,businessName:proposal.name,opportunityGoal:String(proposal.goal),dailyBudget:String(proposal.daily)} : initialForm);
  const [submitted, setSubmitted] = useState<FormState | null>(null);
  const [paymentMode, setPaymentMode] = useState<PaymentMode | null>(null);
  const [checkout, setCheckout] = useState<CheckoutResult | null>(null);
  const [stripeReady, setStripeReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [complete, setComplete] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showHostedPreview, setShowHostedPreview] = useState(false);
  const [setupFeeCad, setSetupFeeCad] = useState(proposal?.setup ?? defaultSetupFeeCad);
  const [feeDraft, setFeeDraft] = useState(String(defaultSetupFeeCad));
  const [editingAmount, setEditingAmount] = useState<EditableAmount | null>(null);
  const [retainer, setRetainer] = useState(proposal?.management ?? 2500);
  const [retainerDraft, setRetainerDraft] = useState("2500");
  const [budgetDraft, setBudgetDraft] = useState("");
  const [error, setError] = useState("");
  const checkoutHost = useRef<HTMLDivElement>(null);
  const checkoutInstance = useRef<EmbeddedCheckout | null>(null);
  const dailyBudget = Number(form.dailyBudget);
  const maximum28DayAdSpend = Number.isFinite(dailyBudget) && dailyBudget > 0
    ? dailyBudget * 28
    : 0;

  function update(field: keyof FormState, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
    setError("");
  }

  function openAmountEditor(amount: EditableAmount) {
    if (amount === "setup") setFeeDraft(String(setupFeeCad));
    else if (amount === "budget") setBudgetDraft(form.dailyBudget);
    else setRetainerDraft(String(retainer));
    setEditingAmount(amount);
    setError("");
  }

  function saveAmount() {
    if (editingAmount === "budget") {
      const next = Number(budgetDraft);
      if (!Number.isFinite(next) || next < 0.01 || next > 100000 || Math.abs(next * 100 - Math.round(next * 100)) > 0.000001) {
        setError("Enter a daily advertising budget between $0.01 and $100,000 USD, with no more than two decimal places.");
        return;
      }
      update("dailyBudget", String(next));
      setEditingAmount(null);
      return;
    }
    const isSetup = editingAmount === "setup";
    const next = Number(isSetup ? feeDraft : retainerDraft);
    if (!Number.isInteger(next) || next < 1 || next > 100000) {
      setError(
        `Enter a whole-dollar ${isSetup ? "setup fee" : "management fee"} between $1 and $100,000 USD.`,
      );
      return;
    }
    if (isSetup) setSetupFeeCad(next);
    else setRetainer(next);
    setEditingAmount(null);
    setError("");
  }

  function closeAmountEditor() {
    setEditingAmount(null);
    setError("");
  }

  function continueToPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try { contractTerms(form); } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Check the contract details."); return;
    }
    setSubmitted({ ...form });
    setPaymentMode(null);
    setCheckout(null);
    setComplete(false);
    setError("");
  }

  function contractTerms(values: FormState) {
    return parseContractTerms({
      version: 1, currency: "USD", legal_name: values.businessName,
      entity_type: values.entityType, jurisdiction: values.jurisdiction,
      signer_name: values.fullName, signer_email: values.email,
      setup_amount_minor: setupFeeCad * 100, retainer_amount_minor: retainer * 100,
      opportunity_goal: Number(values.opportunityGoal),
      daily_budget_minor: Math.round(Number(values.dailyBudget) * 100),
    }, setupFeeCad * 100);
  }

  async function choosePayment(mode: PaymentMode) {
    if (!submitted) return;

    setBusy(true);
    setPaymentMode(mode);
    setCheckout(null);
    setError("");
    setCopied(false);
    setShowHostedPreview(false);
    setEditingAmount(null);

    if (previewMode) {
      setCheckout(
        mode === "embedded"
          ? {
              checkout_client_secret: "preview",
              setup_intent_id: "preview",
            }
          : {
              checkout_url: previewCheckoutUrl,
              setup_intent_id: "preview",
            },
      );
      setBusy(false);
      return;
    }

    try {
      const response = await fetch("/api/start-client", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          business_name: submitted.businessName,
          full_name: submitted.fullName,
          email: submitted.email,
          niche: "Auto detailing",
          general_location: submitted.jurisdiction.trim().slice(0, 160),
          timezone: "America/New_York",
          checkout_mode: mode,
          setup_amount_minor: setupFeeCad * 100,
          contract_terms: contractTerms(submitted),
        }),
      });
      const payload = await response.json();
      const expectedResult =
        mode === "embedded"
          ? payload?.checkout_client_secret
          : payload?.checkout_url;

      if (!response.ok || !expectedResult) {
        throw new Error(payload?.error || "Could not start the payment.");
      }
      setCheckout(payload);
    } catch (caught) {
      setPaymentMode(null);
      setError(
        caught instanceof Error ? caught.message : "Could not start the payment.",
      );
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (
      previewMode ||
      paymentMode !== "embedded" ||
      !checkout?.checkout_client_secret ||
      !stripeReady ||
      !stripePublishableKey ||
      !checkoutHost.current
    ) {
      return;
    }

    let cancelled = false;

    async function mountCheckout() {
      try {
        const stripe = window.Stripe?.(stripePublishableKey);
        if (!stripe) throw new Error("Stripe could not be loaded.");

        const instance = await stripe.initEmbeddedCheckout({
          clientSecret: checkout!.checkout_client_secret!,
          onComplete: () => {
            checkoutInstance.current?.destroy();
            checkoutInstance.current = null;
            setComplete(true);
          },
        });

        if (cancelled || !checkoutHost.current) {
          instance.destroy();
          return;
        }

        checkoutInstance.current = instance;
        instance.mount(checkoutHost.current);
      } catch (caught) {
        setError(
          caught instanceof Error ? caught.message : "Could not load the payment form.",
        );
      }
    }

    void mountCheckout();

    return () => {
      cancelled = true;
      checkoutInstance.current?.destroy();
      checkoutInstance.current = null;
    };
  }, [
    checkout,
    paymentMode,
    previewMode,
    stripePublishableKey,
    stripeReady,
  ]);

  useEffect(() => {
    if (!editingAmount) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") closeAmountEditor();
    }
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [editingAmount]);

  function changeMethod() {
    checkoutInstance.current?.destroy();
    checkoutInstance.current = null;
    setPaymentMode(null);
    setCheckout(null);
    setComplete(false);
    setCopied(false);
    setShowHostedPreview(false);
    setError("");
  }

  function editDetails() {
    changeMethod();
    setSubmitted(null);
  }

  function startAnother() {
    editDetails();
    setForm(initialForm);
    setRetainer(2500);
    setRetainerDraft("2500");
    setSetupFeeCad(defaultSetupFeeCad);
    setFeeDraft(String(defaultSetupFeeCad));
    setEditingAmount(null);
  }

  async function copyPaymentLink() {
    if (!checkout?.checkout_url) return;
    await navigator.clipboard.writeText(checkout.checkout_url);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }

  const paymentView =
    checkout && submitted && paymentMode
      ? { checkout, submitted, paymentMode }
      : null;
  const emailPaymentHref =
    paymentView?.paymentMode === "hosted" && paymentView.checkout.checkout_url
      ? `mailto:${encodeURIComponent(paymentView.submitted.email)}?subject=${encodeURIComponent(
          "DetailEngine setup payment",
        )}&body=${encodeURIComponent(
          `Hi ${paymentView.submitted.fullName},\n\nUse this secure Stripe link to pay the ${formatSetupFee(setupFeeCad)} DetailEngine setup fee:\n\n${paymentView.checkout.checkout_url}\n\nYour account setup will begin after payment is confirmed.`,
        )}`
      : "";

  return (
    <main className={styles.page}>
      <Script
        src="https://js.stripe.com/v3/"
        strategy="afterInteractive"
        onLoad={() => setStripeReady(true)}
        onReady={() => setStripeReady(true)}
      />

      <header className={styles.topbar}>
        <div className={styles.brand}>
          <Image src="/brand/detailengine-horizontal-graphite.svg" alt="DetailEngine" width={220} height={40} priority />
        </div>
        {presentations.length > 0 ? <select aria-label="Sales presentation" value="" onChange={e=>{if(e.target.value)window.location.assign("/start/presentations/"+encodeURIComponent(e.target.value)+"/index.html");}}><option value="">New client setup</option>{presentations.map(p=><option key={p.client_id} value={p.client_id}>{p.title}</option>)}</select> : <span className={styles.pageName}>New client setup</span>}
      </header>

      {editingAmount && !checkout && !complete && (
        <div className={styles.modalBackdrop} onMouseDown={closeAmountEditor}>
          <div
            className={styles.amountModal}
            role="dialog"
            aria-modal="true"
            aria-labelledby="amount-editor-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className={styles.modalHeading}>
              <div>
                <span className={styles.stepLabel}>AMOUNT IN USD</span>
                <h2 id="amount-editor-title">
                  Edit {editingAmount === "setup" ? "setup fee" : editingAmount === "budget" ? "daily ad spend" : "management fee"}
                </h2>
              </div>
              <button className={styles.modalClose} type="button" onClick={closeAmountEditor} aria-label="Close amount editor">×</button>
            </div>
            <AmountEditor
              label={editingAmount === "setup" ? "Setup Fee" : editingAmount === "budget" ? "Daily advertising budget (USD)" : "Management Fee"}
              value={editingAmount === "setup" ? feeDraft : editingAmount === "budget" ? budgetDraft : retainerDraft}
              onChange={editingAmount === "setup" ? setFeeDraft : editingAmount === "budget" ? setBudgetDraft : setRetainerDraft}
              min={editingAmount === "budget" ? 0.01 : 1}
              step={editingAmount === "budget" ? 0.01 : 1}
              onSave={saveAmount}
              onCancel={closeAmountEditor}
            />
            {editingAmount === "budget" && <p className={styles.budgetPreview}>{formatAdSpend(Number(budgetDraft) > 0 && Number.isFinite(Number(budgetDraft)) ? Number(budgetDraft) * 28 : 0)} USD per 28-day cycle</p>}
            {error && <div className={styles.error} role="alert">{error}</div>}
          </div>
        </div>
      )}

      <section className={styles.intro}>
        <h1>Start making your shop more money than ever with DetailEngine</h1>
      </section>

      <section className={styles.card}>
        {complete ? (
          <div className={styles.complete}>
            <div className={styles.check}>✓</div>
            <h1>Payment received</h1>
            <p>
              We are creating {submitted?.businessName || "the client"} and sending
              the setup invitation to {submitted?.email}.
            </p>
            <button className={styles.secondary} type="button" onClick={startAnother}>
              Start another client
            </button>
          </div>
        ) : paymentView?.paymentMode === "embedded" ? (
          <div className={styles.payment}>
            <div className={styles.sectionHeading}>
              <div>
                <span className={styles.stepLabel}>ENTER CARD HERE</span>
                <h1>Payment</h1>
                <p>{paymentView.submitted.businessName} · {paymentView.submitted.email}</p>
              </div>
              <button className={styles.textButton} type="button" onClick={changeMethod}>
                Change method
              </button>
            </div>

            <OrderSummary amountCad={setupFeeCad} />

            {paymentView.checkout.reused && (
              <div className={styles.notice}>
                The open payment session for this client was reused.
              </div>
            )}

            {previewMode ? (
              <PaymentFormPreview
                amountCad={setupFeeCad}
                note="Standard pathway — the client enters their card on this screen."
              />
            ) : (
              <>
                {!stripePublishableKey && (
                  <div className={styles.error} role="alert">
                    Stripe is not configured for this environment.
                  </div>
                )}
                <div ref={checkoutHost} className={styles.checkoutHost} />
              </>
            )}

            {error && <div className={styles.error} role="alert">{error}</div>}
            <p className={styles.secure}>Secure payment form provided by Stripe.</p>
          </div>
        ) : paymentView?.paymentMode === "hosted" ? (
          <div className={styles.payment}>
            <div className={styles.sectionHeading}>
              <div>
                <span className={styles.stepLabel}>SEND PAYMENT LINK</span>
                <h1>Secure payment link</h1>
                <p>Send this link to {paymentView.submitted.email}.</p>
              </div>
              <button className={styles.textButton} type="button" onClick={changeMethod}>
                Change method
              </button>
            </div>

            <OrderSummary amountCad={setupFeeCad} />

            {paymentView.checkout.reused && (
              <div className={styles.notice}>
                The open payment session for this client was reused.
              </div>
            )}

            <div className={styles.linkBox}>
              <span>Stripe Checkout link</span>
              <code>{paymentView.checkout.checkout_url}</code>
            </div>

            <div className={styles.linkActions}>
              <button className={styles.primary} type="button" onClick={copyPaymentLink}>
                {copied ? "Link copied" : "Copy payment link"}
              </button>
              <a className={styles.secondary} href={emailPaymentHref}>
                Email payment link
              </a>
            </div>

            {previewMode ? (
              <button
                className={styles.outlineButton}
                type="button"
                onClick={() => setShowHostedPreview((current) => !current)}
              >
                {showHostedPreview ? "Hide client view" : "Preview what the client sees"}
              </button>
            ) : (
              <a
                className={styles.outlineButton}
                href={paymentView.checkout.checkout_url}
                target="_blank"
                rel="noreferrer"
              >
                Open secure payment page
              </a>
            )}

            {showHostedPreview && (
              <div className={styles.hostedPreview}>
                <div className={styles.hostedBar}>
                  <span>Client view</span>
                  <strong>checkout.stripe.com</strong>
                </div>
                <div className={styles.hostedBody}>
                  <div className={styles.hostedSummary}>
                    <span>DetailEngine</span>
                    <h2>{formatSetupFee(setupFeeCad)}</h2>
                    <p>Setup &amp; implementation</p>
                  </div>
                  <PaymentFormPreview
                    amountCad={setupFeeCad}
                    note="Visual preview only — no payment is created."
                  />
                </div>
              </div>
            )}

            <p className={styles.secure}>
              The client enters payment details directly on Stripe. The same
              verified-payment workflow creates their account and invitation.
            </p>
          </div>
        ) : submitted ? (
          <div className={styles.payment}>
            <div className={styles.sectionHeading}>
              <div>
                <h1>How will they pay?</h1>
                <p>{submitted.businessName} · {formatSetupFee(setupFeeCad)}</p>
              </div>
              <button className={styles.textButton} type="button" onClick={editDetails}>
                Edit details
              </button>
            </div>

            <OrderSummary amountCad={setupFeeCad} />

            <div className={styles.choices}>
              <button
                className={styles.choice}
                type="button"
                disabled={busy}
                onClick={() => void choosePayment("embedded")}
              >
                <strong>Enter card here</strong>
                <span>Use Stripe’s secure payment form on this screen.</span>
              </button>
              <button
                className={styles.choice}
                type="button"
                disabled={busy}
                onClick={() => void choosePayment("hosted")}
              >
                <strong>Send secure payment link</strong>
                <span>Let the client pay privately on checkout.stripe.com.</span>
              </button>
            </div>

            {busy && <div className={styles.notice}>Creating the secure payment…</div>}
            {error && <div className={styles.error} role="alert">{error}</div>}
          </div>
        ) : (
          <>
            <div className={styles.sectionHeading}>
              <div>
                <h1>Payment information</h1>
                <p>Review the amounts and payment rules for the new client.</p>
              </div>
            </div>

            <form onSubmit={continueToPayment} className={styles.form}>
              <h2 className={styles.paymentTimingHeading}>Paid Today:</h2>
              <OrderSummary amountCad={setupFeeCad} onEdit={() => openAmountEditor("setup")} />
              <div className={styles.feeDescription}>
                <p>A one-time, non-refundable fee covering DetailEngine&apos;s initial preparation and setup before work begins:</p>
                <ul className={styles.feeList}>
                  <li>Market research</li>
                  <li>Campaign development</li>
                  <li>Creative development</li>
                  <li>Domain configuration</li>
                  <li>Landing page development</li>
                  <li>Internal training</li>
                </ul>
              </div>

              <h2 className={styles.paymentTimingHeading}>Paid Later:</h2>
              <button className={`${styles.order} ${styles.editableOrder}`} type="button" onClick={() => openAmountEditor("retainer")} aria-label="Edit management fee">
                <span>Management Fee (recurring, paid to DetailEngine)</span><strong>{formatSetupFee(retainer)} USD</strong>
              </button>
              <div className={styles.feeDescription}>
                <ul className={styles.feeList}>
                  <li>Each cycle runs for at least 28 days</li>
                  <li>The full management fee is due only after 28 days have passed and the full target has been reached</li>
                  <li>If the target is not reached by day 28, the same cycle stays open until the target is reached or the client cancels</li>
                  <li>If the client cancels during an open cycle, the management fee is prorated by progress toward the target and capped at the full management fee</li>
                </ul>
              </div>

              <div className={styles.adSpendBlock}>
                <button className={`${styles.order} ${styles.editableOrder}`} type="button" onClick={() => openAmountEditor("budget")} aria-label="Edit daily ad spend">
                  <span>Ad Spend (Recurring, paid to Meta)</span>
                  <span className={styles.adSpendAmounts}>
                    <strong>{formatAdSpend(dailyBudget || 0)} USD / day</strong>
                    <small>{formatAdSpend(maximum28DayAdSpend)} USD / 28-day cycle</small>
                  </span>
                </button>
                <p className={styles.feeDescription}>
                  Cycle spend is the daily budget multiplied by 28. It is paid to Meta as the cost of placing ads on its platform; actual spend may be lower.
                </p>
              </div>

              <div className={styles.formSectionHeading}>
                <h2>Client details</h2>
                <p>Enter the information for the new client.</p>
              </div>

              <label>
                <span>Legal business name</span>
                <input required maxLength={160} autoComplete="organization" value={form.businessName} onChange={(event) => update("businessName", event.target.value)} />
              </label>

                <label><span>Business entity type</span><input required maxLength={80} placeholder="LLC, corporation, sole proprietor" value={form.entityType} onChange={e => update("entityType", e.target.value)} /></label>
                <label><span>Formation state / jurisdiction</span><input required maxLength={120} value={form.jurisdiction} onChange={e => update("jurisdiction", e.target.value)} /></label>
                <label>
                  <span>Client full name</span>
                  <input required maxLength={120} autoComplete="name" value={form.fullName} onChange={(event) => update("fullName", event.target.value)} />
                </label>
                <label>
                  <span>Client email</span>
                  <input required maxLength={254} type="email" autoComplete="email" value={form.email} onChange={(event) => update("email", event.target.value)} />
                </label>
                <label><span>Transfer opportunity goal</span><input required type="number" min={1} max={1000000} step={1} inputMode="numeric" value={form.opportunityGoal} onChange={e => update("opportunityGoal", e.target.value)} /></label>

              {error && <div className={styles.error} role="alert">{error}</div>}

              <button className={styles.primary}>Continue to payment</button>
            </form>
          </>
        )}
      </section>

      <span className={styles.signedIn}>
        Signed in as {staffEmail || staffName}
      </span>
    </main>
  );
}

function OrderSummary({ amountCad, onEdit }: { amountCad: number; onEdit?: () => void }) {
  if (onEdit) {
    return (
      <button className={`${styles.order} ${styles.editableOrder}`} type="button" onClick={onEdit} aria-label="Edit setup fee">
        <span>Setup Fee (paid once, paid to DetailEngine)</span>
        <strong>{formatSetupFee(amountCad)} USD</strong>
      </button>
    );
  }
  return (
    <div className={styles.order}>
      <span>Setup Fee (paid once, paid to DetailEngine)</span>
      <strong>{formatSetupFee(amountCad)} USD</strong>
    </div>
  );
}

function AmountEditor({
  label,
  value,
  onChange,
  onSave,
  onCancel,
  min = 1,
  step = 1,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onSave: () => void;
  onCancel: () => void;
  min?: number;
  step?: number;
}) {
  return (
    <form className={styles.feeEditor} onSubmit={(event) => { event.preventDefault(); onSave(); }}>
      <label>
        <span>{label}</span>
        <input
          autoFocus
          type="number"
          min={min}
          max={100000}
          step={step}
          inputMode={step < 1 ? "decimal" : "numeric"}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      </label>
      <button className={styles.primary} type="submit">
        Save
      </button>
      <button className={styles.textButton} type="button" onClick={onCancel}>
        Cancel
      </button>
    </form>
  );
}

function PaymentFormPreview({
  amountCad,
  note,
}: {
  amountCad: number;
  note: string;
}) {
  return (
    <div className={styles.previewPayment} aria-label="Stripe payment form preview">
      <span>Card information</span>
      <div>1234 1234 1234 1234</div>
      <div className={styles.previewRow}><span>MM / YY</span><span>CVC</span></div>
      <span>Cardholder name</span>
      <div>Full name on card</div>
      <button type="button" disabled>Pay {formatSetupFee(amountCad)}</button>
      <small>{note}</small>
    </div>
  );
}
