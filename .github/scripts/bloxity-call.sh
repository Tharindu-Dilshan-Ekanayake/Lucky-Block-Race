#!/usr/bin/env bash
# One call to a Bloxity / Legion API, tried again while the platform is down or busy, so a
# short outage on Bloxity's side doesn't fail the deploy. Used by deploy.yml:
#
#   bash .github/scripts/bloxity-call.sh "<what>" <curl arguments...>
#
#   2xx                                done; the reply is printed
#   no answer, 408, 425, 429 or 5xx    tried again after a wait, for about 10 minutes
#   anything else (token refused,      fails at once
#   unknown game, bad request)
#
# A failure is reported with its HTTP status, the platform's reply and what to do, as an
# ::error:: line (shown on the run's page and the pull request's checks), not just
# "exit code 22". TOKEN_SECRET (optional) names the secret the token came from, for the
# hint when it's refused.
set -uo pipefail

what="$1"
shift

reply="$(mktemp)"
trap 'rm -f "$reply"' EXIT

# Seconds to wait before each new try: 10 tries over about 10 minutes.
waits=(10 20 30 45 60 75 90 120 150)
tries=$((${#waits[@]} + 1))

# curl exit codes meaning the platform didn't answer (couldn't connect, timed out, the
# connection dropped): worth another try. Any other curl failure (a missing file, a bad
# argument) is a mistake in the workflow and fails at once.
no_answer=" 6 7 16 18 28 35 52 55 56 92 "

# The reply on one line, HTML tags dropped (an nginx error page), at most 300 characters.
reply_line() {
  sed -e 's/<[^>]*>/ /g' "$reply" | tr -s '\r\n\t ' ' ' | sed -e 's/^ //; s/ $//' | cut -c1-300
}

# "HTTP 503", or "no answer" when there was none.
said() {
  if [[ "$status" == 000 ]]; then echo "no answer"; else echo "HTTP $status"; fi
}

for ((try = 1; try <= tries; try++)); do
  : >"$reply"
  status="$(curl -sS -o "$reply" -w '%{http_code}' --connect-timeout 20 --max-time 120 "$@")"
  code=$?
  if ((code != 0)); then
    status=000
    if [[ "$no_answer" == *" $code "* ]]; then retry=1; else retry=0; fi
  else
    case "$status" in
      2??)
        echo "$what: HTTP $status"
        head -c 2000 "$reply"
        echo
        exit 0
        ;;
      408 | 425 | 429 | 5??) retry=1 ;;
      *) retry=0 ;;
    esac
  fi
  echo "$what: try $try of $tries: $(said) $(reply_line)"
  ((retry == 1 && try < tries)) || break
  echo "  Bloxity looks down or busy; trying again in ${waits[try - 1]}s"
  sleep "${waits[try - 1]}"
done

if ((code != 0 && retry == 0)); then
  hint="curl stopped (exit code $code) before the platform answered; see the line above. A problem in this workflow, not on Bloxity's side."
else
  case "$status" in
    401 | 403) hint="the deploy token was refused. Copy the current token from My Games (the eye icon) into the ${TOKEN_SECRET:-LEGION_DEPLOY_TOKEN} repository secret, then re-run this job." ;;
    404) hint="no such game (or API path) on this platform. Check GAME_ID in deploy.yml matches the id on My Games." ;;
    000 | 408 | 425 | 429 | 5??) hint="Bloxity was down or busy for about 10 minutes. Nothing is wrong in this repo: re-run this job once it's back." ;;
    *) hint="the platform refused the request; its reply says why." ;;
  esac
fi
msg="$what failed ($(said)): $hint"
body="$(reply_line)"
if [[ -n "${body// /}" ]]; then msg="$msg Reply: $body"; fi
echo "::error title=$what failed::${msg//%/%25}"
exit 1
