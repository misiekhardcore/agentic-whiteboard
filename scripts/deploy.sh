#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(dirname -- "$SCRIPT_DIR")"

SERVER="${DEPLOY_SERVER:-${SERVER:-}}"
REMOTE_DIR="${DEPLOY_REMOTE_DIR:-/opt/agentic-whiteboard}"
REMOTE_SUPABASE_DIR="$REMOTE_DIR/supabase"
IMAGE="${DEPLOY_IMAGE:-agentic-whiteboard}"
COMPOSE_FILE="${DEPLOY_COMPOSE_FILE:-compose.yml}"
ENV_FILE="${DEPLOY_ENV_FILE:-.env.production}"
SUPABASE_ENV_FILE="${DEPLOY_SUPABASE_ENV_FILE:-supabase/.env.production}"
SUPABASE_COMPOSE_FILE="supabase/docker-compose.yml"
SUPABASE_PROD_COMPOSE_FILE="supabase/docker-compose.prod.yml"
REMOTE_ENV_FILE=".env"
SITE_URL="${DEPLOY_SITE_URL:-}"
SMOKE_PATH="${DEPLOY_SMOKE_PATH:-/sign-in}"
SHA_LENGTH=12
COMPOSE_WAIT_TIMEOUT="${DEPLOY_WAIT_TIMEOUT:-180}"
ALLOW_DIRTY=0
DRY_RUN=0
TAG=""
PREVIOUS_TAG=""
SERVICES=(web agent collab migrate)
SUPABASE_SERVICES=(api-gw db imgproxy meta minio redis rest realtime storage studio)
POLICY_FILES=(
	"supabase/utils/app-db-grants.sql:supabase_admin"
	"supabase/utils/better-auth-rls.sql:postgres"
	"supabase/utils/realtime-rls.sql:supabase_admin"
)

SSH_OPTS=(
	-o ConnectTimeout=10
	-o BatchMode=yes
	-o ServerAliveInterval=30
	-o ServerAliveCountMax=3
)

die() {
	printf 'ERROR: %s\n' "$*" >&2
	exit 1
}

info() {
	printf '    %s\n' "$*"
}

usage() {
	printf 'usage: %s [--allow-dirty] [--dry-run]\n' "${0##*/}"
	printf '\n'
	printf 'Required environment: DEPLOY_SERVER (user@host)\n'
	printf 'Reads %s, %s and %s from the workspace root.\n' "$COMPOSE_FILE" "$ENV_FILE" "$SUPABASE_ENV_FILE"
}

parse_args() {
	while (($#)); do
		case "$1" in
			--allow-dirty) ALLOW_DIRTY=1 ;;
			--dry-run) DRY_RUN=1 ;;
			-h | --help)
				usage
				exit 0
				;;
			*)
				usage >&2
				die "unknown argument: $1"
				;;
		esac
		shift
	done
}

env_get_file() {
	local file="$1" key="$2" line value
	while IFS= read -r line || [[ -n "$line" ]]; do
		line="${line%$'\r'}"
		[[ "$line" =~ ^[[:space:]]*(#|$) ]] && continue
		if [[ "$line" =~ ^[[:space:]]*(export[[:space:]]+)?([A-Za-z_][A-Za-z0-9_]*)[[:space:]]*=(.*)$ ]]; then
			[[ "${BASH_REMATCH[2]}" == "$key" ]] || continue
			value="${BASH_REMATCH[3]}"
			value="${value#"${value%%[![:space:]]*}"}"
			value="${value%"${value##*[![:space:]]}"}"
			if [[ "$value" =~ ^\"(.*)\"$ ]] || [[ "$value" =~ ^\'(.*)\'$ ]]; then
				value="${BASH_REMATCH[1]}"
			fi
			printf '%s' "$value"
			return 0
		fi
	done <"$file"
}

env_get() {
	env_get_file "$ENV_FILE" "$1"
}

image_name() {
	printf '%s-%s:%s' "$IMAGE" "$1" "$TAG"
}

dockerfile_for() {
	case "$1" in
		web) printf 'apps/web/Dockerfile' ;;
		agent) printf 'apps/agent/Dockerfile' ;;
		collab) printf 'apps/collab/Dockerfile' ;;
		migrate) printf 'packages/db/Dockerfile' ;;
	esac
}

remote() {
	ssh "${SSH_OPTS[@]}" "$SERVER" "$@"
}

remote_compose() {
	local tag="$1" command="$2"
	remote "cd '$REMOTE_DIR' && TAG='$tag' docker compose $command"
}

remote_supabase() {
	remote "cd '$REMOTE_SUPABASE_DIR' && docker compose -f docker-compose.yml -f docker-compose.prod.yml $1"
}

preflight() {
	cd -- "$ROOT_DIR"

	[[ -n "$SERVER" ]] || die "DEPLOY_SERVER is required (user@host)"
	[[ -f "$COMPOSE_FILE" ]] || die "$COMPOSE_FILE is missing"
	[[ -f "$ENV_FILE" ]] || die "$ENV_FILE is missing"
	[[ -f "$SUPABASE_COMPOSE_FILE" ]] || die "$SUPABASE_COMPOSE_FILE is missing"
	[[ -f "$SUPABASE_PROD_COMPOSE_FILE" ]] || die "$SUPABASE_PROD_COMPOSE_FILE is missing"
	[[ -f "$SUPABASE_ENV_FILE" ]] || die "$SUPABASE_ENV_FILE is missing"

	local tool
	for tool in git docker ssh gzip curl tar; do
		command -v "$tool" >/dev/null 2>&1 || die "$tool not found in PATH"
	done
	docker info >/dev/null 2>&1 || die "the Docker daemon is not reachable"

	local service
	for service in "${SERVICES[@]}"; do
		[[ -f "$(dockerfile_for "$service")" ]] || die "$(dockerfile_for "$service") is missing"
	done

	local policy
	for policy in "${POLICY_FILES[@]}"; do
		[[ -f "${policy%%:*}" ]] || die "${policy%%:*} is missing"
	done

	APP_HOSTNAME="$(env_get APP_HOSTNAME)"
	[[ -n "$APP_HOSTNAME" ]] || die "APP_HOSTNAME is missing from $ENV_FILE"
	[[ -n "$SITE_URL" ]] || SITE_URL="https://$APP_HOSTNAME"

	local supabase_public_url
	supabase_public_url="$(env_get_file "$SUPABASE_ENV_FILE" SUPABASE_PUBLIC_URL)"
	[[ "$supabase_public_url" == "https://$APP_HOSTNAME" ]] ||
		die "SUPABASE_PUBLIC_URL in $SUPABASE_ENV_FILE must be https://$APP_HOSTNAME"

	TAG="$(git rev-parse --short="$SHA_LENGTH" HEAD)"
	if [[ -n "$(git status --porcelain)" ]]; then
		((ALLOW_DIRTY)) || die "the working tree has uncommitted changes; commit them or use --allow-dirty"
		TAG="${TAG}-dirty"
	fi

	info "commit tag: $TAG"
	for service in "${SERVICES[@]}"; do
		info "image: $(image_name "$service")"
	done
	info "server: $SERVER ($REMOTE_DIR)"
	info "site: $SITE_URL"
}

sync_config() {
	info "syncing $COMPOSE_FILE and the production env to $SERVER:$REMOTE_DIR"
	remote "mkdir -p '$REMOTE_DIR' '$REMOTE_SUPABASE_DIR'"
	scp "${SSH_OPTS[@]}" "$COMPOSE_FILE" "$SERVER:$REMOTE_DIR/compose.yml"
	scp "${SSH_OPTS[@]}" "$ENV_FILE" "$SERVER:$REMOTE_DIR/$REMOTE_ENV_FILE"
	remote "chmod 600 '$REMOTE_DIR/$REMOTE_ENV_FILE' && test -s '$REMOTE_DIR/$REMOTE_ENV_FILE'"

	info "syncing the Supabase stack and its production env to $SERVER:$REMOTE_SUPABASE_DIR"
	scp "${SSH_OPTS[@]}" "$SUPABASE_COMPOSE_FILE" "$SERVER:$REMOTE_SUPABASE_DIR/docker-compose.yml"
	scp "${SSH_OPTS[@]}" "$SUPABASE_PROD_COMPOSE_FILE" "$SERVER:$REMOTE_SUPABASE_DIR/docker-compose.prod.yml"
	scp "${SSH_OPTS[@]}" "$SUPABASE_ENV_FILE" "$SERVER:$REMOTE_SUPABASE_DIR/$REMOTE_ENV_FILE"
	tar -C supabase -cf - volumes utils | remote "tar -C '$REMOTE_SUPABASE_DIR' -xf -"
	remote "chmod 600 '$REMOTE_SUPABASE_DIR/$REMOTE_ENV_FILE' && test -s '$REMOTE_SUPABASE_DIR/$REMOTE_ENV_FILE'"
}

remember_previous_image() {
	PREVIOUS_TAG="$(remote "cd '$REMOTE_DIR' && TAG='$TAG' docker compose ps -q web 2>/dev/null | head -n 1" | tr -d '\r')"
	if [[ -n "$PREVIOUS_TAG" ]]; then
		PREVIOUS_TAG="$(remote "docker inspect --format '{{.Config.Image}}' '$PREVIOUS_TAG' 2>/dev/null" | tr -d '\r')"
		PREVIOUS_TAG="${PREVIOUS_TAG#"$IMAGE-web:"}"
	fi
	if [[ -n "$PREVIOUS_TAG" ]]; then
		info "previous image tag: $PREVIOUS_TAG"
	else
		info "previous image tag: none"
	fi
}

build_images() {
	local service image
	for service in "${SERVICES[@]}"; do
		image="$(image_name "$service")"
		info "building $image on the laptop"
		if [[ "$service" == "web" ]]; then
			docker build \
				--build-arg "NEXT_PUBLIC_SITE_URL=$SITE_URL" \
				--file "$(dockerfile_for "$service")" \
				--tag "$image" \
				.
		else
			docker build \
				--file "$(dockerfile_for "$service")" \
				--tag "$image" \
				.
		fi
	done
}

transfer_images() {
	local service image
	for service in "${SERVICES[@]}"; do
		image="$(image_name "$service")"
		info "streaming $image to $SERVER"
		docker save "$image" | gzip -1 | ssh "${SSH_OPTS[@]}" "$SERVER" "gzip -dc | docker load"
		remote "docker image inspect '$image' >/dev/null"
	done
}

rollback() {
	local reason="$1"
	printf 'WARNING: %s; rolling back\n' "$reason" >&2

	if [[ -z "$PREVIOUS_TAG" ]]; then
		printf 'WARNING: no previous image is recorded; leaving the server for inspection\n' >&2
		exit 1
	fi

	if remote_compose "$PREVIOUS_TAG" "up -d --wait --wait-timeout $COMPOSE_WAIT_TIMEOUT web agent collab"; then
		info "rolled back to tag $PREVIOUS_TAG"
	else
		printf 'WARNING: rollback to tag %s failed\n' "$PREVIOUS_TAG" >&2
	fi

	exit 1
}

start_supabase() {
	info "starting the Supabase stack on $SERVER"
	if ! remote "cd '$REMOTE_SUPABASE_DIR' && docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --wait --wait-timeout $COMPOSE_WAIT_TIMEOUT ${SUPABASE_SERVICES[*]}"; then
		remote_supabase "logs --tail=200" || true
		die "the Supabase stack failed to start"
	fi
}

start_stack() {
	info "starting the stack on $SERVER"
	if ! remote_compose "$TAG" "up -d --wait --wait-timeout $COMPOSE_WAIT_TIMEOUT"; then
		remote_compose "$TAG" "logs --tail=200 web agent collab migrate" || true
		rollback "the stack failed to start on $TAG"
	fi
}

apply_sql() {
	local file="$1" role="$2"
	ssh "${SSH_OPTS[@]}" "$SERVER" \
		"cd '$REMOTE_SUPABASE_DIR' && docker compose -f docker-compose.yml -f docker-compose.prod.yml exec -T db psql -v ON_ERROR_STOP=1 -U '$role' -d agentic_whiteboard_v2" <"$file"
}

apply_policies() {
	info "applying database grants and policies"
	local policy file role
	for policy in "${POLICY_FILES[@]}"; do
		file="${policy%%:*}"
		role="${policy##*:}"
		if ! apply_sql "$file" "$role"; then
			rollback "applying $file failed"
		fi
	done
}

ensure_media_bucket() {
	local key output status body
	key="$(env_get SUPABASE_SECRET_KEY)"
	if [[ -z "$key" ]]; then
		printf 'ERROR: SUPABASE_SECRET_KEY is missing from %s\n' "$ENV_FILE" >&2
		return 1
	fi

	info "ensuring the private media bucket exists"
	if ! output="$(curl -sS \
		--max-time 30 \
		-w $'\n%{http_code}' \
		-X POST "$SITE_URL/storage/v1/bucket" \
		-H "apikey: $key" \
		-H "authorization: Bearer $key" \
		-H 'content-type: application/json' \
		--data '{"id":"media","name":"media","public":false}')"; then
		printf 'ERROR: could not reach %s/storage/v1/bucket\n' "$SITE_URL" >&2
		return 1
	fi

	status="${output##*$'\n'}"
	body="${output%$'\n'*}"
	if [[ "$status" == 2* ]] || [[ "$body" == *"already exists"* ]]; then
		info "media bucket ready"
		return 0
	fi

	printf 'ERROR: creating the media bucket failed with HTTP %s: %s\n' "$status" "$body" >&2
	return 1
}

verify_deployment() {
	info "smoke-testing $SITE_URL$SMOKE_PATH"
	if ! curl -fsS \
		--retry 5 \
		--retry-delay 3 \
		--retry-connrefused \
		--max-time 15 \
		-o /dev/null "$SITE_URL$SMOKE_PATH"; then
		rollback "the smoke test failed for $SITE_URL$SMOKE_PATH"
	fi
	info "smoke test passed"
}

main() {
	parse_args "$@"
	preflight

	if ((DRY_RUN)); then
		info "dry run: nothing is built, transferred or restarted"
		return 0
	fi

	sync_config
	remember_previous_image
	build_images
	transfer_images
	start_supabase
	start_stack
	apply_policies
	if ! ensure_media_bucket; then
		rollback "creating the media bucket failed"
	fi
	verify_deployment

	printf 'Deployment complete: tag %s at %s\n' "$TAG" "$SITE_URL"
}

main "$@"
