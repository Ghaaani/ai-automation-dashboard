<?php

namespace App\Outbound;

/**
 * Decides whether the server may call an address a user typed.
 * Without this, a workflow could read the cloud provider's metadata service, the database or an admin page
 * on the private network (server-side request forgery).
 */
class OutboundGuard
{
    /** Ranges that are not covered by PHP's own private and reserved filters. */
    private const BLOCKED = [
        '100.64.0.0/10',   // shared address space, used inside clouds
        '192.0.0.0/24',
        '192.0.2.0/24',
        '192.88.99.0/24',
        '198.18.0.0/15',
        '198.51.100.0/24',
        '203.0.113.0/24',
        '224.0.0.0/4',     // multicast
        '64:ff9b::/96',    // IPv4 inside IPv6
        '64:ff9b:1::/48',
        '100::/64',
        '2001::/23',
        '2001:db8::/32',
        '2002::/16',
        'fc00::/7',
        'fe80::/10',
        'fec0::/10',
        'ff00::/8',
    ];

    /** @param  (callable(string): list<string>)|null  $resolver */
    public function __construct(private $resolver = null) {}

    /**
     * Checks an address and looks up its host once. The caller must connect to the returned IP,
     * so that a second lookup cannot give a different answer (DNS rebinding).
     *
     * @return array{url: string, host: string, port: int, ip: string}
     */
    public function check(string $url): array
    {
        $parts = parse_url($url);

        if (! is_array($parts) || ! isset($parts['scheme'], $parts['host']) || preg_match('/[\s\x00-\x1f\\\\]/', $url)) {
            throw new OutboundException('This is not a complete web address. It should start with https://.');
        }

        $scheme = strtolower($parts['scheme']);
        if (! in_array($scheme, ['http', 'https'], true)) {
            throw new OutboundException('Only http and https addresses can be called.');
        }

        if (isset($parts['user']) || isset($parts['pass'])) {
            throw new OutboundException('Leave the user name and password out of the address.');
        }

        $host = strtolower(trim($parts['host'], '[]'));
        $port = $parts['port'] ?? ($scheme === 'https' ? 443 : 80);
        $allowed = $this->isAllowedLocally($host, $port);

        if (! $allowed && ! in_array($port, config('dashboard.outbound.ports'), true)) {
            throw new OutboundException("Port {$port} cannot be called.");
        }

        $ips = filter_var($host, FILTER_VALIDATE_IP) ? [$host] : $this->resolve($host);

        if ($ips === []) {
            throw new OutboundException("The address {$host} was not found.", true);
        }

        foreach ($ips as $ip) {
            if (! $allowed && ! $this->isPublic($ip)) {
                throw new OutboundException("{$host} is on a private network, so it cannot be called.");
            }
        }

        return ['url' => $url, 'host' => $host, 'port' => $port, 'ip' => $ips[0]];
    }

    public function isPublic(string $ip): bool
    {
        // ::ffff:10.0.0.1 is 10.0.0.1 in disguise.
        $packed = @inet_pton($ip);
        if ($packed === false) {
            return false;
        }
        if (strlen($packed) === 16 && str_starts_with($packed, str_repeat("\0", 10)."\xff\xff")) {
            $ip = (string) inet_ntop(substr($packed, 12));
        }

        if (! filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE)) {
            return false;
        }

        foreach (self::BLOCKED as $range) {
            if ($this->inRange($ip, $range)) {
                return false;
            }
        }

        return true;
    }

    private function isAllowedLocally(string $host, int $port): bool
    {
        return ! app()->isProduction()
            && in_array("{$host}:{$port}", config('dashboard.outbound.allow_private'), true);
    }

    private function inRange(string $ip, string $range): bool
    {
        [$net, $bits] = explode('/', $range);
        $a = inet_pton($ip);
        $b = inet_pton($net);

        if ($a === false || $b === false || strlen($a) !== strlen($b)) {
            return false;
        }

        $bytes = intdiv((int) $bits, 8);
        $rest = (int) $bits % 8;

        if (strncmp($a, $b, $bytes) !== 0) {
            return false;
        }

        $mask = $rest === 0 ? 0 : (0xFF << (8 - $rest)) & 0xFF;

        return $rest === 0 || (ord($a[$bytes]) & $mask) === (ord($b[$bytes]) & $mask);
    }

    /** @return list<string> */
    private function resolve(string $host): array
    {
        if ($this->resolver !== null) {
            return ($this->resolver)($host);
        }

        $ips = gethostbynamel($host) ?: [];
        foreach (@dns_get_record($host, DNS_AAAA) ?: [] as $record) {
            $ips[] = $record['ipv6'];
        }

        return $ips;
    }
}
