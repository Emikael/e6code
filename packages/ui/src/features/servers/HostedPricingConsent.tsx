import { Button } from "@openbot/ui";
import { useText } from "../../text";

const CONSENT_POLICY_MARKER = "";
const CONSENT_TERMS_MARKER = "";
const CONSENT_MARKERS = new RegExp(`(${CONSENT_POLICY_MARKER}|${CONSENT_TERMS_MARKER})`);

export interface ConsentStatementProps {
  onOpenPrivacy?: (() => void) | undefined;
  onOpenTerms?: (() => void) | undefined;
}

/** "I accept {policy}, {terms}": each is a button only when a page is given for it; E6 has no such pages in release 1. */
export function ConsentStatement(props: ConsentStatementProps) {
  const { t } = useText();
  const piece = (value: string) => {
    if (value === CONSENT_POLICY_MARKER) return link(t("sitePage.pricing.consent.policy"), props.onOpenPrivacy);
    if (value === CONSENT_TERMS_MARKER) return link(t("sitePage.pricing.consent.terms"), props.onOpenTerms);
    return value;
  };
  const link = (label: string, open: (() => void) | undefined) =>
    open ? (
      <Button variant="link" class="hosted-pricing-link" onClick={() => open()}>
        {label}
      </Button>
    ) : (
      label
    );
  return (
    <>
      {t("sitePage.pricing.consent.statement", { policy: CONSENT_POLICY_MARKER, terms: CONSENT_TERMS_MARKER })
        .split(CONSENT_MARKERS)
        .filter((value) => value !== "")
        .map(piece)}
    </>
  );
}
