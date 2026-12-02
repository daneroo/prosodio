#!/usr/bin/env bash
# Standalone benchmark. Usage: bash whisper-parallel-prototype.sh [audio] [model] [duration-seconds] [3]
# Pass 3 as the fourth argument to run only three-stream trials.
set -euo pipefail
export LC_ALL=C

repo_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd)
audio=${1:-"$repo_root/fixtures/audio/alice-30m.m4b"}
model=${2:-"$repo_root/data/transcribe/models/ggml-tiny.en.bin"}
duration_sec=${3:-1800}
whisper=$(command -v whisper-cli)

if [[ ! -r "$audio" || ! -r "$model" ]]; then
  printf 'Audio and model files must be readable.\nAudio: %s\nModel: %s\n' "$audio" "$model" >&2
  exit 1
fi
if [[ ! "$duration_sec" =~ ^[1-9][0-9]*$ ]]; then
  printf 'Duration must be a positive number of seconds.\n' >&2
  exit 1
fi

case ${4:-default} in
  default)
    stream_counts=(1 2)
    thread_counts=(6 3)
    process_names=(a b)
    ;;
  3)
    stream_counts=(3)
    thread_counts=(6 4 3)
    process_names=(a b c)
    ;;
  *)
    printf 'Pass 3 as the fourth argument for three-stream trials.\n' >&2
    exit 1
    ;;
esac

scratch=$(mktemp -d "${TMPDIR:-/tmp}/whisper-parallel.XXXXXX")
active_pids=()

stop_and_wait() {
  kill "$1" 2>/dev/null || true
  wait "$1" 2>/dev/null || true
}

cleanup() {
  local pid
  for pid in "${active_pids[@]:-}"; do
    if [[ -n "$pid" ]]; then
      stop_and_wait "$pid"
    fi
  done
  rm -rf -- "$scratch"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

run_whisper() {
  local threads=$1 output="$scratch/$2"
  shift 2
  exec "$whisper" --file "$scratch/clip.wav" --model "$model" \
    --threads "$threads" --output-vtt --output-file "$output" \
    "$@" >"$output.log" 2>&1
}

run_timed_whisper() {
  local threads=$1 label=$2 pid
  local TIMEFORMAT='%3R'
  run_whisper "$threads" "$label" &
  pid=$!
  trap 'stop_and_wait "$pid"; exit 143' TERM
  { time wait "$pid"; } 2>"$scratch/$label.seconds"
  printf '  Process %s: %s s\n' "${label##*-}" "$(<"$scratch/$label.seconds")"
}

wait_for_streams() {
  local pid failed=0
  for pid in "${active_pids[@]}"; do
    wait "$pid" || failed=1
  done
  active_pids=()
  return "$failed"
}

run_trial() {
  local streams=$1 threads=$2 failed=0 name label
  local -a timing_files=()
  for name in "${process_names[@]}"; do
    label="${streams}x${threads}-$name"
    run_timed_whisper "$threads" "$label" &
    active_pids+=("$!")
    if ((${#active_pids[@]} == streams)); then
      wait_for_streams || failed=1
    fi
  done

  for name in "${process_names[@]}"; do
    label="${streams}x${threads}-$name"
    if ((failed)) || [[ ! -s "$scratch/$label.vtt" ]]; then
      tail -n 15 "$scratch/$label.log" >&2
      failed=1
    fi
    timing_files+=("$scratch/$label.seconds")
  done
  if ((failed)); then
    return 1
  fi
  awk '{ sum += $1 } END { printf "  Mean process time: %.3f s\n", sum / NR }' "${timing_files[@]}"
}

"$whisper" --version
printf 'Preparing the first %s seconds of %s with %s\n' "$duration_sec" "${audio##*/}" "${model##*/}"
ffmpeg -nostdin -hide_banner -loglevel error -i "$audio" -t "$duration_sec" \
  -acodec pcm_s16le -ar 16000 -ac 1 "$scratch/clip.wav"
if ! (run_whisper 6 warmup --duration 15000); then
  tail -n 15 "$scratch/warmup.log" >&2
  exit 1
fi

TIMEFORMAT='  Time to finish all: %3R s'
for threads in "${thread_counts[@]}"; do
  for streams in "${stream_counts[@]}"; do
    if ((streams == 1)); then
      mode='Sequential (one active process)'
    else
      mode="Parallel ($streams active processes)"
    fi
    printf '%s, %s threads per process, %s transcriptions total\n' "$mode" "$threads" "${#process_names[@]}"
    time run_trial "$streams" "$threads"
  done
done
