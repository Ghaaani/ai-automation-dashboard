<?php

namespace Tests\Feature;

use App\Models\Connection;
use App\Outbound\OutboundClient;
use App\Outbound\OutboundException;
use App\Outbound\OutboundGuard;
use App\Support\Signature;
use Illuminate\Support\Facades\Http;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class OutboundTest extends TestCase
{
    public static function refused(): array
    {
        return array_map(fn ($u) => [$u], [
            'this computer' => 'http://127.0.0.1/', 'its name' => 'http://localhost/', 'short form' => 'http://127.1/', 'as a number' => 'http://2130706433/', 'in hex' => 'http://0x7f.0.0.1/',
            'zero' => 'http://0.0.0.0/', 'office network' => 'https://10.0.0.5/', 'home network' => 'http://192.168.1.1/', 'middle range' => 'http://172.16.0.1/',
            'cloud metadata' => 'http://169.254.169.254/latest/meta-data/', 'shared range' => 'http://100.100.100.200/',
            'ipv6 this computer' => 'http://[::1]/', 'ipv4 inside ipv6' => 'http://[::ffff:10.0.0.1]/', 'ipv6 private' => 'http://[fd00::1]/', 'ipv6 link' => 'http://[fe80::1]/', 'nat64' => 'http://[64:ff9b::a00:1]/',
            'name that leads inside' => 'https://inside.example.com/', 'unknown name' => 'https://nowhere.example.com/',
            'file' => 'file:///etc/passwd', 'gopher' => 'gopher://api.example.com/', 'password' => 'https://a:b@api.example.com/', 'database port' => 'http://api.example.com:3306/',
            'new line' => "https://api.example.com/\r\nX: 1", 'nothing' => '',
        ]);
    }

    #[DataProvider('refused')]
    public function test_these_addresses_are_never_called(string $url): void
    {
        Http::fake();
        $this->names(['api.example.com' => ['93.184.216.34'], 'inside.example.com' => ['93.184.216.34', '10.0.0.8'],
            'localhost' => ['127.0.0.1'], '127.1' => ['127.0.0.1'], '2130706433' => ['127.0.0.1'], '0x7f.0.0.1' => ['127.0.0.1']]);

        try {
            app(OutboundClient::class)->send('GET', $url);
            $this->fail('The address was called.');
        } catch (OutboundException) {
            Http::assertNothingSent();
        }
    }

    public function test_a_public_address_is_fine(): void
    {
        $this->assertSame('93.184.216.34', app(OutboundGuard::class)->check('https://api.example.com/x?y=1')['ip']);
        $this->assertTrue(app(OutboundGuard::class)->isPublic('2606:4700:4700::1111'));
    }

    public function test_the_local_exception_is_ignored_in_production(): void
    {
        config(['dashboard.outbound.allow_private' => ['localhost:5678']]);
        $this->names(['localhost' => ['127.0.0.1']]);
        $guard = app(OutboundGuard::class);
        $this->assertSame(5678, $guard->check('http://localhost:5678/webhook/x')['port']);

        $this->app->detectEnvironment(fn () => 'production');
        $this->expectException(OutboundException::class);
        $guard->check('http://localhost:5678/webhook/x');
    }

    public function test_a_redirect_is_not_followed(): void
    {
        Http::fake(['*' => Http::response('', 302, ['Location' => 'http://169.254.169.254/'])]);

        $this->expectExceptionMessage('redirect');
        app(OutboundClient::class)->send('GET', 'https://api.example.com/');
    }

    public function test_values_in_an_address_and_headers_stay_in_their_place(): void
    {
        $user = $this->signIn();
        Http::fake(['*' => Http::response(['ok' => true])]);
        $this->runNow($this->workflow($user, self::oneStep('http', [
            'method' => 'POST', 'url' => 'https://api.example.com/orders/{{start.message}}',
            'headers' => [['name' => 'X-Note', 'value' => "a\r\nHost: evil"], ['name' => 'Host', 'value' => 'evil.example']],
            'fields' => [['name' => 'text', 'value' => '{{start.message}}']],
        ])), ['message' => '../../admin?x=1&"b']);

        Http::assertSent(fn ($r) => $r->url() === 'https://api.example.com/orders/..%2F..%2Fadmin%3Fx%3D1%26%22b'
            && $r['text'] === '../../admin?x=1&"b' && ! str_contains($r->header('X-Note')[0], "\n") && $r->header('Host') !== ['evil.example']);
    }

    public function test_n8n_gets_a_signed_message_and_its_address_stays_secret(): void
    {
        $user = $this->signIn();
        $made = $this->postJson('/api/v1/connections', ['name' => 'My n8n', 'url' => 'https://n8n.example.com/webhook/very-secret'])->assertCreated()->json('data');
        $this->assertStringNotContainsString('very-secret', $this->getJson('/api/v1/connections')->assertJsonPath('data.0.host', 'n8n.example.com')->getContent());
        $this->assertStringNotContainsString('very-secret', Connection::query()->toBase()->value('url'));

        Http::fake(['n8n.example.com/*' => Http::sequence()->push('down', 500)->push(['received' => true])]);
        $run = $this->runNow($this->workflow($user, self::oneStep('n8n', [
            'connection_id' => $made['id'], 'retries' => 1, 'fields' => [['name' => 'text', 'value' => '{{start.message}}']],
        ], '{{step.body.received}}')), ['message' => 'Hi']);

        $this->assertSame(['answer' => true], $run->output);
        $this->assertStringNotContainsString('very-secret', $this->getJson("/api/v1/runs/{$run->id}")->getContent());
        Http::assertSent(fn ($r) => $r->header('X-Signature')[0] === Signature::make($made['secret'], (int) $r->header('X-Timestamp')[0], $r->body()));
        $this->assertCount(1, Http::recorded()->map(fn ($pair) => $pair[0]->header('X-Delivery-Id')[0])->unique());
    }

    public function test_a_private_address_cannot_be_saved_as_a_connection(): void
    {
        $this->signIn();
        $this->postJson('/api/v1/connections', ['name' => 'x', 'url' => 'https://inside.example.com/webhook/1'])->assertUnprocessable()->assertJsonValidationErrors('url');
    }

    public function test_the_connection_test_says_what_n8n_answered(): void
    {
        $this->signIn();
        $id = $this->postJson('/api/v1/connections', ['name' => 'x', 'url' => 'https://n8n.example.com/webhook/1'])->json('data.id');

        Http::fakeSequence('n8n.example.com/*')->push('not registered', 404)->push('ok');
        $this->postJson("/api/v1/connections/{$id}/test")->assertUnprocessable()->assertJsonPath('code', 'not_accepted');
        $this->postJson("/api/v1/connections/{$id}/test")->assertOk();
        $this->assertNotNull(Connection::find($id)->last_ok_at);
    }
}
