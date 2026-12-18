#!/usr/bin/env bash
# Wait until every ECS service in a cluster has finished rolling out.
#
# Fails if a rollout fails, the circuit breaker rolls a service back, or the
# timeout is hit. Run right after `terraform apply`.
#
# Usage: wait-ecs-stable.sh <cluster> [timeout-seconds] [poll-seconds]
set -euo pipefail

CLUSTER="${1:?usage: wait-ecs-stable.sh <cluster> [timeout] [poll]}"
TIMEOUT="${2:-1200}"
POLL="${3:-15}"
SUMMARY="${GITHUB_STEP_SUMMARY:-/dev/null}"

mapfile -t ARNS < <(aws ecs list-services --cluster "$CLUSTER" \
  --query 'serviceArns[]' --output text | tr '\t' '\n' | sed '/^$/d')
if [ "${#ARNS[@]}" -eq 0 ]; then
  echo "No services in $CLUSTER"
  exit 0
fi

# describe-services takes at most 10 services per call.
describe() {
  local i
  for ((i = 0; i < ${#ARNS[@]}; i += 10)); do
    aws ecs describe-services --cluster "$CLUSTER" \
      --services "${ARNS[@]:i:10}" --output json
  done | jq -s '[.[].services[]]'
}

# Task definition each service should end on (set by terraform apply).
EXPECTED=$(describe | jq -c 'map({(.serviceName): .taskDefinition}) | add')

deadline=$((SECONDS + TIMEOUT))
while :; do
  STATE=$(describe | jq -c --argjson want "$EXPECTED" '
    map(
      . as $s
      | ($s.deployments | map(select(.status == "PRIMARY")) | first) as $p
      | {
          name: $s.serviceName,
          running: $s.runningCount,
          desired: $s.desiredCount,
          deployments: ($s.deployments | length),
          rollout: ($p.rolloutState // "UNKNOWN"),
          failed: any($s.deployments[]; .rolloutState == "FAILED"),
          rolled_back: ($p.taskDefinition != $want[$s.serviceName])
        }
      | .done = (.rollout == "COMPLETED" and .deployments == 1
                 and .running == .desired and (.rolled_back | not))
    )')

  echo "--- $(date -u +%H:%M:%S)"
  jq -r '.[] | "\(.name): \(.rollout) \(.running)/\(.desired) deployments=\(.deployments)"' <<<"$STATE"

  bad=$(jq -r '.[] | select(.failed or .rolled_back) | .name' <<<"$STATE")
  if [ -n "$bad" ]; then
    echo "::error::Rollout failed or rolled back: $(echo "$bad" | tr '\n' ' ')"
    {
      echo "### ECS rollout failed ($CLUSTER)"
      jq -r '.[] | "- \(.name): \(.rollout) \(.running)/\(.desired)"' <<<"$STATE"
    } >>"$SUMMARY"
    exit 1
  fi

  if jq -e 'all(.done)' <<<"$STATE" >/dev/null; then
    {
      echo "### ECS services stable ($CLUSTER)"
      jq -r '.[] | "- \(.name): \(.running)/\(.desired)"' <<<"$STATE"
    } >>"$SUMMARY"
    echo "All services stable."
    exit 0
  fi

  if [ "$SECONDS" -ge "$deadline" ]; then
    echo "::error::Timed out after ${TIMEOUT}s waiting for $CLUSTER"
    exit 1
  fi
  sleep "$POLL"
done
