#!/bin/sh
# A stand-in for gh with the pull requests and issues of a made-up organization, acme, for screenshots.
case "$1 $2" in
  "--version "*) echo "gh version 2.80.0"; exit 0 ;;
  "auth status") echo "Logged in to github.com"; exit 0 ;;
esac
if [ "$1" = api ] && [ "$2" = graphql ]; then
  now=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  # number repo title author ci mergeable draft myreview approvals changes
  pr() {
    reviews=""
    [ "$9" -ge 1 ] && reviews='{"state":"APPROVED","author":{"login":"sam-k"}}'
    [ "${10}" = yes ] && reviews="${reviews:+$reviews,}{\"state\":\"CHANGES_REQUESTED\",\"author\":{\"login\":\"lee-r\"}}"
    printf '{"number":%s,"title":"%s","url":"https://github.com/acme/%s/pull/%s","isDraft":%s,"updatedAt":"%s","headRefOid":"abc%s","mergeable":"%s","repository":{"nameWithOwner":"acme/%s","databaseId":%s},"author":{"login":"%s"},"viewerLatestReview":%s,"latestOpinionatedReviews":{"nodes":[%s]},"commits":{"nodes":[{"commit":{"statusCheckRollup":{"state":"%s"}}}]}}' \
      "$1" "$3" "$2" "$1" "$7" "$now" "$1" "$6" "$2" "$1" "$4" "$8" "$reviews" "$5"
  }
  issue() { printf '{"number":%s,"title":"%s","url":"https://github.com/acme/%s/issues/%s","updatedAt":"%s","repository":{"nameWithOwner":"acme/%s","databaseId":%s},"author":{"login":"%s"}}' "$1" "$3" "$2" "$1" "$now" "$2" "$1" "$4"; }
  case "$*" in
    *'is:pr assignee:@me'*)
      nodes="$(pr 164 design-system 'Add a compact size to the Select' ana-p SUCCESS MERGEABLE false null 0 no)" ;;
    *assignee:@me*)
      nodes="$(issue 512 billing-service 'Export invoices as CSV' ana-p),$(issue 88 docs-site 'Explain the API keys page' maria-dev)" ;;
    *review-requested*)
      nodes="$(pr 482 web-app 'Add a dark mode to the settings page' maria-dev SUCCESS MERGEABLE false null 1 no),$(pr 219 api-gateway 'Retry webhooks with exponential backoff' sam-k PENDING MERGEABLE false '{"state":"COMMENTED"}' 0 no),$(pr 77 billing-service 'Prorate refunds for annual plans' lee-r SUCCESS CONFLICTING false null 0 no)" ;;
    *)
      nodes="$(pr 156 design-system 'Button focus ring meets WCAG 2.2' dev FAILURE MERGEABLE false null 0 yes),$(pr 33 docs-site 'Getting started guide' dev SUCCESS MERGEABLE true null 0 no)" ;;
  esac
  printf '{"data":{"viewer":{"login":"dev"},"search":{"nodes":[%s]}}}' "$nodes"
  exit 0
fi
[ "$1" = api ] && { echo '{"id":4242}'; exit 0; }
exit 0
