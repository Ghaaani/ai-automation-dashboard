<?php

namespace App\Support;

class Like
{
    /**
     * A "contains" search in which % and _ mean themselves. The same on MySQL and SQLite.
     *
     * @return array{string, list<string>}
     */
    public static function contains(string $column, string $text): array
    {
        $escaped = str_replace(['!', '%', '_'], ['!!', '!%', '!_'], mb_strtolower($text));

        return ["lower({$column}) like ? escape '!'", ["%{$escaped}%"]];
    }
}
