# CRBOX Google Ads Controlled Import Apply Approval

## Executive summary

- Phase: 3G
- Mode: google_ads_controlled_import_apply_approval_only
- Generated: 2026-06-27T23:46:25.759Z
- Overall status: approval_gate_ready_mapping_review_required
- applyAllowed: false
- executeNow: false
- Actions approved for future apply: 4
- Actions blocked: 1
- Actions requiring mapping review: 2

This phase is approval-only. It does not modify Google Ads, import conversions, create conversion actions, create campaigns, or modify GA4/GTM/Meta/runtime files.

## Planned conversion action approval table

| Event | Proposed action | Recommendation | Conversions column | Disposition | Approval status | Risk | Go/no-go |
| --- | --- | --- | --- | --- | --- | --- | --- |
| quote_request_submit_success | CRBOX - Quote Request Submitted | primary | true | map_existing_action_before_apply | requires_mapping_review_approval | medium_duplicate_risk_until_mapped | no_go_until_mapping_review_approved |
| signup_success | CRBOX - Signup Completed | primary_quality_dependent | quality_dependent | map_existing_action_before_apply | requires_mapping_review_approval | medium_duplicate_risk_until_mapped | no_go_until_mapping_review_approved |
| contact_form_submit_success | CRBOX - Contact Form Submitted | secondary_observation | false | create_or_import_as_secondary_observation_after_approval | requires_secondary_observation_approval | medium_if_used_for_bidding | go_after_manual_approval_no_apply_now |
| calculator_result | CRBOX - Calculator Result Generated | secondary_observation | false | create_or_import_as_secondary_observation_after_approval | requires_secondary_observation_approval | medium_if_used_for_bidding | go_after_manual_approval_no_apply_now |
| whatsapp_click | CRBOX - WhatsApp Click | secondary_observation | false | create_or_import_as_secondary_observation_after_approval | requires_secondary_observation_approval | medium_if_used_for_bidding | go_after_manual_approval_no_apply_now |
| email_click | CRBOX - Email Click | secondary_observation | false | create_or_import_as_secondary_observation_after_approval | requires_secondary_observation_approval | medium_if_used_for_bidding | go_after_manual_approval_no_apply_now |
| phone_click | CRBOX - Phone Click | blocked | false | block | blocked_until_call_tracking | high_if_unblocked_without_call_tracking | no_go_blocked |

## Key blocking findings

- quote_request_submit_success has an existing same-event Google Ads/GA4 action and requires mapping review before any create/import.
- signup_success has an existing same-event Google Ads/GA4 action and requires mapping review before any create/import.
- phone_click remains blocked until call tracking exists.
- GA4 link status remains requires_manual_confirmation.

## Manual confirmations required

- Business owner must approve Phase 3G before any later controlled apply phase.
- GA4-Google Ads link status must be manually confirmed.
- Conversion goals state must be reviewed manually.
- Existing quote_request_submit_success action must be mapped/reused or explicitly approved before any creation/import.
- Existing signup_success action must be mapped/reused or explicitly approved before any creation/import.
- signup_success quality handling must be approved before inclusion in the conversions column.
- Secondary conversions must remain observation-only unless explicitly approved otherwise.
- phone_click must remain blocked until call tracking exists.
- No fake conversion values may be assigned.
- Auto-tagging state has been checked and should be preserved.
- Approve Google Ads account ID and MCC/login account.
- Confirm GA4-Google Ads link status manually.
- Review conversion goals state manually.
- Confirm include-in-conversions-column settings before any apply.
- Confirm no fake conversion values.
- Confirm no campaigns, audiences, or remarketing lists are created in the future import apply phase.
- GA4 link status remains requires_manual_confirmation.
- Map or explicitly approve handling for existing action match on quote_request_submit_success.
- Map or explicitly approve handling for existing action match on signup_success.
- quote_request_submit_success requires explicit mapping decision for existing action: CRBOX Website (web) quote_request_submit_success.
- signup_success requires explicit mapping decision for existing action: CRBOX Website (web) signup_success.

## Recommended next phase

Phase 3H - Google Ads Controlled Import Apply Execution

## Safety confirmations

- GA4 writes made: false
- GTM writes made: false
- GTM published: false
- Google Ads writes made: false
- Google Ads conversion actions created: false
- Google Ads conversions imported: false
- Google Ads campaigns created: false
- Meta touched: false
- Runtime files touched: false
- Secrets/tokens/PII/raw click IDs printed: false
- applyAllowed: false
- executeNow: false
