<?php

namespace App\Ai;

/**
 * Answers without a model, a key or a network, so the whole product can be tried for free.
 * It follows fixed rules: the same question always gets the same answer. Every text starts with
 * "Demo answer", and the app labels these answers too, so nobody takes them for a real model.
 */
class DemoProvider implements AiProvider
{
    /** Words that point to a choice. The first part of the option's name is looked up here. */
    private const HINTS = [
        'urgent' => ['urgent', 'asap', 'immediately', 'blocked', 'cannot', "can't", 'today', 'broken', 'refund', 'angry', 'bloqu', 'aujourd'],
        'high' => ['urgent', 'asap', 'immediately', 'blocked', 'today', 'broken'],
        'billing' => ['invoice', 'refund', 'charge', 'charged', 'payment', 'paid', 'price', 'facture', 'paiement'],
        'delivery' => ['deliver', 'delivery', 'parcel', 'shipping', 'arrive', 'late', 'livraison', 'colis'],
        'technical' => ['error', 'bug', 'crash', 'login', 'password', 'broken', 'connexion', 'erreur'],
        'complaint' => ['angry', 'disappointed', 'unacceptable', 'refund', 'complain', 'broken'],
        'positive' => ['thank', 'great', 'love', 'perfect', 'happy', 'merci'],
        'negative' => ['angry', 'bad', 'late', 'broken', 'refund', 'disappointed'],
        'yes' => ['yes', 'interested', 'want', 'would like'],
    ];

    public function __construct(private readonly int $wordDelayMs = 0) {}

    public function name(): string
    {
        return 'demo';
    }

    public function complete(AiRequest $request): AiResult
    {
        $question = $this->question($request);
        $data = null;

        if ($request->fields !== []) {
            $data = [];
            foreach ($request->fields as $field) {
                $data[$field['name']] = $this->value($field, $question);
            }
            $text = (string) json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        } else {
            $text = $this->answer($question);
        }

        return new AiResult(
            text: $text,
            inputTokens: self::countTokens($request->system.' '.implode(' ', array_column($request->messages, 'content'))),
            outputTokens: self::countTokens($text),
            provider: $this->name(),
            data: $data,
        );
    }

    public function stream(AiRequest $request, callable $onText): AiResult
    {
        $result = $this->complete($request);

        foreach (preg_split('/(?<=\s)/u', $result->text) ?: [] as $word) {
            $onText($word);
            if ($this->wordDelayMs > 0) {
                usleep($this->wordDelayMs * 1000);
            }
        }

        return $result;
    }

    /** A rough count, four characters to a token. Good enough to show how the usage pages work. */
    public static function countTokens(string $text): int
    {
        return (int) max(1, ceil(mb_strlen($text) / 4));
    }

    private function question(AiRequest $request): string
    {
        $last = $request->messages[array_key_last($request->messages)] ?? [];

        return trim((string) ($last['content'] ?? ''));
    }

    private function answer(string $question): string
    {
        $sentences = $this->sentences($question);

        if ($sentences === []) {
            return 'Demo answer. There was no text to work with.';
        }

        $words = str_word_count($question);
        $main = implode(' ', array_slice($sentences, 0, 2));

        return "Demo answer, no AI model was called. I read {$words} words. The main part is: “{$main}” "
            .'Add an OpenAI key in Settings to get a real answer here.';
    }

    /** @param array<string, mixed> $field */
    private function value(array $field, string $question): mixed
    {
        $text = mb_strtolower($this->subject($question));

        return match ($field['type'] ?? 'text') {
            'number' => preg_match('/\d+(?:[.,]\d+)?/', $text, $m) ? (float) str_replace(',', '.', $m[0]) : 0,
            'boolean' => $this->pointsTo('urgent', $text),
            'choice' => $this->choose($field['options'] ?? [], $text),
            default => 'Demo: '.mb_strimwidth($this->sentences($this->subject($question))[0] ?? 'nothing to read', 0, 140, '…'),
        };
    }

    /** @param list<string> $options */
    private function choose(array $options, string $text): string
    {
        foreach ($options as $option) {
            if ($this->pointsTo(mb_strtolower($option), $text)) {
                return $option;
            }
        }

        // Nothing fits, so take the last one. People usually put "other" or "normal" there.
        return (string) end($options);
    }

    private function pointsTo(string $option, string $text): bool
    {
        foreach (self::HINTS[$option] ?? [$option] as $hint) {
            if (str_contains($text, $hint)) {
                return true;
            }
        }

        return false;
    }

    /** The part of a prompt after the last blank line or "Message:" is usually the text to work on. */
    private function subject(string $question): string
    {
        $parts = preg_split('/\n\s*\n|(?:message|text|email)\s*:\s*/iu', $question) ?: [$question];
        $last = trim((string) end($parts));

        return $last === '' ? $question : $last;
    }

    /** @return list<string> */
    private function sentences(string $text): array
    {
        $flat = trim((string) preg_replace('/\s+/u', ' ', $text));

        return $flat === '' ? [] : (preg_split('/(?<=[.!?؟])\s+/u', $flat) ?: []);
    }
}
