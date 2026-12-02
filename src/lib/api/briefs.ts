const BASE = process.env.NEXT_PUBLIC_API_URL;

/** One per-field problem from a 400 `BRIEF_SUBMISSION_INVALID` response. */
export interface BriefFieldError {
  field: string;
  code: string;
  message: string;
}

/** Thrown when the backend refuses a brief; carries every field problem at once. */
export class BriefSubmissionError extends Error {
  readonly errors: BriefFieldError[];

  constructor(message: string, errors: BriefFieldError[]) {
    super(message);
    this.name = 'BriefSubmissionError';
    this.errors = errors;
  }
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    // NestJS's ValidationPipe returns `message` as an array of internal
    // field-validation strings (e.g. "property X should not exist") - never
    // fit for display. A single string `message` is a deliberate backend
    // error (e.g. a business-rule rejection) and is safe to show as-is.
    if (data.code === 'BRIEF_SUBMISSION_INVALID' && Array.isArray(data.errors)) {
      throw new BriefSubmissionError(
        typeof data.message === 'string' ? data.message : 'This brief cannot be submitted yet.',
        data.errors as BriefFieldError[]
      );
    }

    const message = Array.isArray(data.message)
      ? 'We could not process your submission. Please check your details and try again.'
      : (data.message ?? 'Something went wrong. Please try again.');
    throw new Error(message);
  }

  return data as T;
}

export interface SubmitBriefPayload {
  brandName: string;
  contactEmail: string;
  contactName?: string;
  /** Budget in kobo; omit when it can't be resolved to a number. */
  budget?: number;
  timeline?: string;
  campaignBrief?: string;

  // Step 1: Brand / Company Information
  companyWebsite?: string;
  country?: string;
  industry?: string;
  typeOfBusiness?: string;
  contactPhone?: string;
  marketingOptIn?: boolean;

  // Step 2: Campaign Objectives
  campaignName?: string;
  /** Single-select on the backend (CreateBriefDto.campaignGoal) - one value, not an array. */
  campaignGoal?: string;
  /** Must be one of the backend's CampaignType enum values: sponsored_content, ugc_content_only, posting_only. */
  campaignType?: string;
  targetAudiences?: string[];
  targetMarkets?: string[];

  // Step 3: Creator Preferences
  preferredCreatorTier?: string;
  /** Per-platform tier selections, e.g. `[{ platform: 'Instagram', tiers: ['Micro'] }]`. */
  preferredTiers?: Array<{ platform: string; tiers: string[] }>;
  contentCategories?: string[];
  platforms?: string[];
  brandCreatorFit?: string;
  /** Only collected by the standalone /brief page today. */
  creatorCountNeeded?: number;
  creatorGender?: string;
  /**
   * Only accepted (and required) when creatorGender is 'Both' - the backend
   * rejects either being present for any other gender selection, and
   * rejects a 'Both' brief that's missing either one.
   */
  maleCreatorCount?: number;
  femaleCreatorCount?: number;
  creatorAgeRange?: string;

  // Step 4: Budget & Payment Preference
  /** One of the backend's five Naira buckets, e.g. '₦1M - ₦2.5M'. No other currency is accepted yet. */
  budgetRange?: string;
  /** Required, not blank, max 100 characters. */
  paymentModel?: string;

  // Step 5: Timeline & Deliverables
  /** "YYYY-MM-DD", not before today in Nigeria time (UTC+1). Required. */
  campaignStartDate?: string;
  /** Free-text, display only. The backend's rules check campaignDurationDays. */
  campaignDuration?: string;
  /** Whole days, 1 to 365. Required on every campaign type. */
  campaignDurationDays?: number;
  /** Creator delivery timeline. Required except for posting_only, which must not send them. */
  turnaroundValue?: number;
  /** days | weeks | months | years */
  turnaroundUnit?: string;
  /** Backend-recognized deliverable labels only - see CreateBriefDto.deliverables. */
  deliverables?: Array<{ label: string; quantity: number; otherDetail?: string }>;
  /**
   * Required when creatorCountNeeded > 1, rejected when it's 1 or unset.
   * 'per_creator' | 'aggregate' (Prisma DeliverablesScope enum).
   */
  deliverablesScope?: string;
  /**
   * Required when campaignType is 'posting_only' and the deliverables'
   * quantities sum to more than 1 post; rejected otherwise. Unit is one of
   * the Prisma DurationUnit values: days | weeks | months | years.
   */
  postingWindowValue?: number;
  postingWindowUnit?: string;

  // Step 6: Additional Information
  // No `howHeard`/referral-source field exists on the backend DTO - fold any
  // such answer into `campaignBrief` instead of sending it (it was rejected
  // outright as an unknown property).
  collaborationType?: string;
  communityInterest?: string;
  additionalNotes?: string;

  // Step 7: Agreement & Submission
  authorizationConfirmed?: boolean;
  termsAgreed?: boolean;

  /**
   * Explicit path choice, distinct from the count-derived pathTag - only
   * send this if the UI itself asked the brand to pick a path (e.g. a
   * future single-vs-multi selector); omit to let the backend derive the
   * path purely from creatorCountNeeded, as it does today.
   */
  intendedPath?: BriefPathTag;

  // Attribution metadata
  locationDetected?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  referrerUrl?: string;
}

/** Routing hint derived from creatorCountNeeded (1 = single, 2+ = multi). */
export type BriefPathTag = 'single-creator' | 'multi-creator';

/**
 * Where to send the brand after submission - single-creator goes to the
 * pitch route, multi-creator to the sourcing tail (terms, mobilization
 * invoice, sourcing desk).
 */
export type BriefNextRoute = 'pitch' | 'sourcing-tail';

export interface SubmitBriefResponse {
  message: string;
  briefId: string;
  /**
   * Guest token bound to this brief - the client's only way to resume it
   * later (via resumeBrief) without an account. Persist it (see
   * @/lib/guest-brief-token) immediately; it is never re-issued.
   */
  guestToken: string;
  pathTag: BriefPathTag;
  nextRoute: BriefNextRoute;
  /** Present only for single-creator briefs - a single resolved figure. */
  budget?: number;
  /** Present only for multi-creator briefs - a resolved range. */
  budgetMinKobo?: number | null;
  budgetMaxKobo?: number | null;
  /** Brand-facing brief id, e.g. `SCN-2025-0847` - present once the backend assigns one. */
  reference?: string;
  /** Where the confirmation email was sent, if different from the submitted email. */
  contactEmail?: string;
  /** Present when the brief resolves immediately to a mobilization fee. */
  pricing?: BriefPricing;
}

/**
 * Mobilization pricing for a brief. All money fields are in kobo, and the
 * `Kobo` suffixes match the backend's field names exactly - don't rename them
 * to friendlier labels, or every amount silently renders as ₦0 (formatNaira
 * turns `undefined` into ₦0 rather than throwing).
 *
 * `totalDueNowKobo` equals `sourcingFeeKobo`.
 */
export interface BriefPricing {
  requestedCreators?: number;
  sourcingFeeKobo?: number;
  totalDueNowKobo?: number;
}

/**
 * Routes a "Find a Creator" submission into the admin B2B Briefs module
 * (`POST /briefs/find-a-creator` on the backend, unauthenticated) - the sole
 * persistence path for brand brief submissions (Supabase was removed from this
 * flow). Called from the browser by `/brief`, and server-side by
 * `/api/brand-brief` for BrandBriefForm.
 *
 * The backend rejects unknown properties, so callers must send this flat shape
 * rather than the grouped form state - see `@/lib/brief-payload` for the
 * mapping helpers both callers share.
 *
 * Everything beyond `message` is optional: a backend that doesn't yet return
 * a reference / pricing leaves the brand on the inline success step instead of
 * the payment page.
 */
export function submitBrief(payload: SubmitBriefPayload) {
  return post<SubmitBriefResponse>('/briefs/find-a-creator', payload);
}

export interface BriefResumeCommitmentFee {
  status: string;
  amount: number | null;
  paidAt: string | null;
  /** Transaction reference for the settled fee, shown on the paid receipt. */
  paymentReference?: string | null;
}

export interface BriefResumeResponse {
  id: string;
  /** Brand-facing brief id, e.g. `SCN-2025-0847`. */
  reference?: string;
  brandName: string;
  contactName: string | null;
  contactEmail: string;
  budget: number | null;
  budgetIncomplete: boolean;
  timeline: string | null;
  status: string;
  source: string;
  /** Brand-facing status label, e.g. "Awaiting Payment", "Sourcing Creators". */
  tag: string;
  pathTag: BriefPathTag;
  nextRoute: BriefNextRoute;
  /** Present only for multi-creator briefs - a resolved range. */
  budgetMinKobo?: number | null;
  budgetMaxKobo?: number | null;
  /** Raw budget bucket text, e.g. '₦5M–₦10M'. */
  budgetRange?: string | null;
  paymentModel?: string | null;
  ongoingCollaboration?: string | null;
  campaignName?: string | null;
  creatorCountNeeded: number | null;
  platforms: string[];
  campaignBrief: string | null;
  commitmentFee: BriefResumeCommitmentFee | null;
  /** Live pricing breakdown - the source of truth for `/brief/payment`. */
  pricing?: BriefPricing;
  submittedDate?: string;
  /**
   * Historically carried a hosted payment link. The current backend does not
   * return one from resume (payment is initialized through `payBrief`), so
   * treat this as legacy and optional.
   */
  paymentUrl?: string;
}

/**
 * Resumes a website-submitted brief by its guest token (`POST /briefs/resume`
 * on the backend, unauthenticated) - see
 * AdminBriefsService.resumeByGuestToken. Called server-side from
 * `/api/brief-status`.
 */
export function resumeBrief(token: string) {
  return post<BriefResumeResponse>('/briefs/resume', { token });
}

/**
 * Independently asks Paystack to verify the brief's payment (`POST
 * /briefs/find-a-creator/verify-payment`, unauthenticated) instead of
 * waiting on our own async webhook - call this right after the inline
 * checkout SDK reports success. Same response shape as `resumeBrief`; the
 * backend races this against the webhook, so whichever confirms first wins.
 */
export function verifyBriefPayment(token: string) {
  return post<BriefResumeResponse>('/briefs/find-a-creator/verify-payment', { token });
}

/**
 * A discount code previewed against a brief's mobilization pricing. Narrower
 * than the subscription `DiscountPreview` in `auth.ts` - the brief-scoped
 * endpoint carries no planId/planName/currency, because the "plan" is the
 * brief itself. Amounts are server-computed kobo, never derived client-side.
 */
export interface BriefDiscountPreview {
  discountCodeId: string;
  code: string;
  discountType: string;
  discountValue: number;
  originalAmount: number;
  discountAmount: number;
  finalAmount: number;
}

/**
 * Previews a discount code against a brief's current pricing before payment
 * (`POST /briefs/find-a-creator/discount-preview`, unauthenticated - scoped by
 * guest token rather than a plan id). Called from the browser by
 * `/brief/payment`.
 */
export function previewBriefDiscount(token: string, discountCode: string) {
  return post<BriefDiscountPreview>('/briefs/find-a-creator/discount-preview', {
    token,
    discountCode,
  });
}

export interface PayBriefPayload {
  token: string;
  payerFirstName: string;
  payerLastName: string;
  payerEmail: string;
  discountCode?: string;
}

export interface PayBriefResponse {
  /**
   * Paystack checkout URL. Absent when the fee settles server-side with
   * nothing to collect (e.g. a 100%-off code), in which case re-read the
   * brief's state with `resumeBrief` instead of opening a checkout.
   */
  paymentUrl?: string;
  /** Paystack access code; empty when the active provider is Flutterwave. */
  accessCode?: string;
  /** Active payment provider. Absent on an older backend, meaning Paystack. */
  provider?: 'paystack' | 'flutterwave';
  /** Flutterwave popup parameters, used exactly as given. Null for Paystack. */
  inline?: FlutterwaveInline | null;
}

export interface FlutterwaveInline {
  publicKey: string;
  txRef: string;
  /** Naira, not kobo. */
  amount: number;
  currency: string;
  customer: { email: string; [key: string]: unknown };
  meta?: Record<string, unknown>;
  customizations?: Record<string, unknown>;
}

/**
 * Collects payer details and initializes the Paystack checkout for a brief's
 * commitment fee (`POST /briefs/find-a-creator/pay`, unauthenticated). Called
 * from the browser by `/brief/payment`.
 */
export function payBrief(payload: PayBriefPayload) {
  return post<PayBriefResponse>('/briefs/find-a-creator/pay', payload);
}
