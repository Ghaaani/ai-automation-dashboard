#!/bin/sh
# Two queue workers and the clock in one service. If one part stops, the service stops, and the host starts it again.
set -e
php artisan config:cache
php artisan schedule:work &
CLOCK=$!
php artisan queue:work --timeout=150 --sleep=1 --max-time=3600 &
ONE=$!
php artisan queue:work --timeout=150 --sleep=1 --max-time=3600 &
TWO=$!
trap 'kill $CLOCK $ONE $TWO 2>/dev/null' INT TERM EXIT
while kill -0 $CLOCK 2>/dev/null && kill -0 $ONE 2>/dev/null && kill -0 $TWO 2>/dev/null; do sleep 2; done
