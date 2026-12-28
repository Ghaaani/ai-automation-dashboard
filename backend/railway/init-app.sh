#!/bin/sh
# Runs once before a new version goes live.
set -e
php artisan migrate --force
php artisan config:cache
php artisan route:cache
php artisan event:cache
