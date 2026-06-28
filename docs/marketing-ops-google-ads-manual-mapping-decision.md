# CRBOX Google Ads Manual Mapping Decision Review

## Executive summary

- Phase: 3G-Review
- Overall status: owner_mapping_decisions_recorded_pre_execution
- applyAllowed: false
- executeNow: false
- Actions recommended to reuse/map: 2
- Actions recommended to create: 4
- Actions blocked: 1
- Approved reuse/map count: 2
- Approved create-secondary count: 4
- Approved blocked count: 1
- Manual decisions still required: 0
- Phase 3H executed: false
- Phase 3H can proceed to dry-run/apply-plan only: true

This artifact is human review only. It performs no Google Ads writes and does not create/import conversions or campaigns.

## Decision table

| Event | Proposed action | Role | Existing match | Recommendation | Owner-approved decision | Conversions column | Risk | Owner decision |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| quote_request_submit_success | CRBOX - Quote Request Submitted | primary | CRBOX Website (web) quote_request_submit_success | reuse_or_map_existing | APPROVE_REUSE_EXISTING_AS_PRIMARY | true | medium_duplicate_risk_until_mapped | Use/map the existing action as the canonical quote lead conversion. Do not create a duplicate. |
| signup_success | CRBOX - Signup Completed | primary_quality_dependent | CRBOX Website (web) signup_success | reuse_or_map_existing | APPROVE_REUSE_EXISTING_QUALITY_PENDING | quality_dependent | medium_duplicate_risk_until_mapped | Use/map the existing action. Do not create a duplicate. Keep conversions-column inclusion quality-dependent and avoid primary bidding until signup quality is confirmed. |
| contact_form_submit_success | CRBOX - Contact Form Submitted | secondary | none | create_new_after_approval | APPROVE_CREATE_SECONDARY_EXCLUDED | false | medium_if_used_for_bidding | Create/import only as secondary observation and exclude from conversions column initially. |
| calculator_result | CRBOX - Calculator Result Generated | secondary | none | create_new_after_approval | APPROVE_CREATE_SECONDARY_EXCLUDED | false | medium_if_used_for_bidding | Create/import only as secondary observation and exclude from conversions column initially. |
| whatsapp_click | CRBOX - WhatsApp Click | secondary | none | create_new_after_approval | APPROVE_CREATE_SECONDARY_EXCLUDED | false | medium_if_used_for_bidding | Create/import only as secondary observation and exclude from conversions column initially. |
| email_click | CRBOX - Email Click | secondary | none | create_new_after_approval | APPROVE_CREATE_SECONDARY_EXCLUDED | false | medium_if_used_for_bidding | Create/import only as secondary observation and exclude from conversions column initially. |
| phone_click | CRBOX - Phone Click | blocked | none | block | KEEP_BLOCKED | false | high_if_unblocked_without_call_tracking | Keep blocked until call tracking confirms completed and qualified calls. |

## Required mapping decisions

- quote_request_submit_success: Owner must decide whether to reuse/map the existing hidden GA4 imported action "CRBOX Website (web) quote_request_submit_success" as the canonical quote lead conversion, or explicitly approve a separate new action. Do not create a duplicate by default.
- signup_success: Owner must decide whether to reuse/map the existing hidden GA4 imported action "CRBOX Website (web) signup_success" and whether signup quality is strong enough for conversions-column inclusion. Do not create a duplicate by default.

## Recommended next step

Proceed to Phase 3H dry-run/apply-plan review only. Do not execute Google Ads writes until separately approved.

## Safety confirmations

- Google Ads writes made: false
- Google Ads conversion actions created: false
- Google Ads conversions imported: false
- Google Ads campaigns created: false
- GA4/GTM/Meta/runtime changes made: false
- Secrets/tokens/PII/raw click IDs printed: false
- applyAllowed: false
- executeNow: false
