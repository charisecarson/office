<?php
// Страница «Маркетинг» без WordPress: ключи, очистка значений, пределы, Markdown-экспорт/импорт, предпросмотр.
// Запуск: php tools/promo-unit.php
define( 'ABSPATH', __DIR__ );

class WP_Error {
	public function __construct( public string $code = '', public string $message = '', public $data = null ) {}
	public function get_error_message(): string {
		return $this->message;
	}
}
function is_wp_error( $x ): bool {
	return $x instanceof WP_Error;
}
function wp_json_encode( $v, int $flags = 0 ) {
	return json_encode( $v, $flags );
}
function wp_check_invalid_utf8( string $s ): string {
	return $s;
}
function esc_attr( string $s ): string {
	return htmlspecialchars( $s, ENT_QUOTES );
}
function wp_strip_all_tags( string $s ): string {
	return strip_tags( $s );
}
function wp_kses( string $html, array $allowed, array $protocols = array() ): string {
	$html = (string) preg_replace( '~<(script|style)\b.*?</\1>~is', '', $html );
	return (string) preg_replace_callback(
		'~<(/?)([a-zA-Z][a-zA-Z0-9]*)([^>]*)>~',
		static function ( array $m ) use ( $allowed ): string {
			$tag = strtolower( $m[2] );
			if ( ! isset( $allowed[ $tag ] ) ) {
				return '';
			}
			return '<' . $m[1] . $tag . ( '' === $m[1] ? $m[3] : '' ) . '>';
		},
		$html
	);
}

require __DIR__ . '/../plugin/office-core/includes/class-text.php';
require __DIR__ . '/../plugin/office-core/includes/class-sanitizer.php';
require __DIR__ . '/../plugin/office-core/includes/class-db.php';
require __DIR__ . '/../plugin/office-core/includes/class-tool-page.php';
require __DIR__ . '/../plugin/office-core/includes/class-tools.php';
require __DIR__ . '/../plugin/office-core/includes/tool-pages/class-promo.php';

use Office\Core\Tool_Pages\Promo;

function ok( bool $cond, string $msg ): void {
	if ( ! $cond ) {
		fwrite( STDERR, "FAIL: $msg\n" );
		exit( 1 );
	}
}

$page = new Promo();
ok( 'promo' === $page->key(), 'ключ по умолчанию promo' );
ok( 'Маркетинг' === $page->title(), 'название по умолчанию Маркетинг' );
ok( 'chart' === $page->icon(), 'значок по умолчанию chart' );

$dyn = new Promo( 'promo-ab12cd' );
ok( 'promo-ab12cd' === $dyn->key(), 'динамический ключ сохраняется' );

// Валидация ключей.
foreach ( array( 'cfg.title', 'cfg.tab', 'cfg.icon', 'cfg.seed', 'cfg.off', 'cfg.pstart', 'cfg.pend', 'cfg.g_emails', 'cfg.g_practice', 'cfg.g_orders', 'cfg.h_posts', 'cfg.h_emails', 'cfg.h_replies', 'cfg.h_dialogs', 'pl.b170', 'post.ps0001', 'cmt.cm0001', 'lead.ld0001', 'pr.pr0001', 'day.2026-03-10', 'wk.2026-W11' ) as $k ) {
	ok( $page->valid_key( $k ), "ключ $k допустим" );
}
foreach ( array( 'cfg.unknown', 'pl.ab', 'post.BAD', 'day.2026-02-31', 'wk.2026-W00', 'wk.2026-W54', 'other.1234' ) as $k ) {
	ok( ! $page->valid_key( $k ), "ключ $k отклоняется" );
}

// Настройки cfg.*.
ok( '6,7' === $page->clean_value( 'cfg.off', '7, 6, 6' ), 'cfg.off нормализуется и сортируется' );
ok( '' === $page->clean_value( 'cfg.off', '' ), 'cfg.off пустой допускается' );
ok( is_wp_error( $page->clean_value( 'cfg.off', '8' ) ), 'cfg.off 8 отклонён' );
ok( '30' === $page->clean_value( 'cfg.g_emails', '30' ), 'cfg.g_emails 30' );
ok( is_wp_error( $page->clean_value( 'cfg.h_posts', '0' ) ), 'cfg.h_posts 0 отклонён' );

// Площадка.
$pl_json = (string) json_encode(
	array(
		'n'  => 'B17',
		'u'  => 'https://www.b17.ru',
		'r'  => 'Полезные статьи',
		'gp' => 2,
		'lp' => 4,
		'gc' => 3,
		'lc' => 10,
		'c'  => 2,
		'o'  => 0,
	),
	JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES
);
$clean_pl = $page->clean_value( 'pl.b170', $pl_json );
ok( is_string( $clean_pl ), 'площадка проходит очистку' );
ok( is_wp_error( $page->clean_value( 'pl.b170', '{"n":"X","u":"javascript:alert(1)"}' ) ), 'опасная ссылка площадки отклонена' );

// Публикация с замерами D+1 и D+7.
$post_json = (string) json_encode(
	array(
		'p'  => 'b170',
		't'  => 'Тема статьи',
		'f'  => 'Статья',
		's'  => 'pub',
		'd'  => '2026-03-10',
		'u'  => 'https://www.b17.ru/article/1/',
		'm1' => array( 'v' => 120, 'r' => 5, 'c' => 1, 'cl' => 3, 'l' => 1, 'd' => '2026-03-11' ),
		'm7' => array( 'v' => 340, 'r' => 12 ),
	),
	JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES
);
$clean_post = $page->clean_value( 'post.ps0001', $post_json );
ok( is_string( $clean_post ), 'публикация с замерами проходит очистку' );

// Публикация с форматированным HTML-текстом (и удалением script).
$rich_post = $page->clean_value(
	'post.ps0002',
	(string) json_encode(
		array(
			'p' => 'b170',
			't' => 'Статья с разметкой',
			's' => 'draft',
			'x' => '<p><strong>Жирный</strong> и <em>курсив</em></p><ul><li>Пункт</li></ul><script>alert(1)</script>',
		),
		JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES
	)
);
ok( is_string( $rich_post ) && str_contains( $rich_post, '<strong>Жирный</strong>' ) && ! str_contains( $rich_post, '<script>' ), 'форматированный HTML публикации сохраняется и очищается от скриптов' );

// Лид.
$lead_json = (string) json_encode(
	array(
		'n'   => 'Анна',
		'w'   => 'https://anna.example.com',
		'e'   => 'anna@example.com',
		'src' => 'B17',
		'ab'  => 'a',
		'd'   => '2026-03-12',
		'amt' => '25000',
		'st'  => 'paid',
	),
	JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES
);
$clean_lead = $page->clean_value( 'lead.ld0001', $lead_json );
ok( is_string( $clean_lead ) && str_contains( $clean_lead, '"ab":"A"' ), 'лид очищается и нормализует A/B' );

// Практика, день, неделя.
ok( is_string( $page->clean_value( 'pr.pr0001', '{"d":"2026-03-12","w":"Созвон","f":"Отказ","h":"Согласие","imp":"Чётче оффер"}' ) ), 'практика проходит очистку' );
ok( is_string( $page->clean_value( 'day.2026-03-12', '{"a":["post:ps0001"],"t":[{"id":"t1","n":"Написать пост","d":1}]}' ) ), 'день проходит очистку' );
ok( is_string( $page->clean_value( 'wk.2026-W11', '{"w":"Статья","n":"Мало писем","c":"Утром 5 писем"}' ) ), 'итоги недели проходят очистку' );

// Экспорт и обратный разбор Markdown.
$exported = $page->export(
	array(
		'cfg.off'     => '6,7',
		'pl.b170'     => $clean_pl,
		'post.ps0001' => $clean_post,
		'lead.ld0001' => $clean_lead,
	),
	array( 'title' => 'Тест' )
);
$parsed = $page->parse( $exported );
ok( count( $parsed['values'] ) === 4 && empty( $parsed['errors'] ), 'экспорт и разбор Markdown совпадают' );

// describe().
$desc = $page->describe( 'lead.ld0001', $clean_lead );
ok( 'Лид' === $desc[0] && str_contains( $desc[1], 'Анна' ), 'describe() форматирует лида' );

// Лимиты check_write().
$too_many = array();
for ( $i = 0; $i <= Promo::PL_MAX; $i++ ) {
	$too_many[ 'pl.pl' . str_pad( (string) $i, 4, '0', STR_PAD_LEFT ) ] = $clean_pl;
}
ok( is_wp_error( $page->check_write( $too_many, array() ) ), 'превышение лимита площадок блокируется' );

// Длинная статья свыше 20 000 знаков проходит очистку.
$long_article = '<p>' . str_repeat( 'Длинный текст статьи для проверки лимита. ', 600 ) . '</p>';
$clean_long   = $page->clean_value(
	'post.ps0003',
	(string) json_encode(
		array( 'p' => 'b170', 't' => 'Большая статья', 's' => 'draft', 'x' => $long_article ),
		JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES
	)
);
ok( is_string( $clean_long ) && mb_strlen( $clean_long ) > 20000, 'статья длиннее 20 000 знаков сохраняется' );

echo "OK: promo-unit\n";
