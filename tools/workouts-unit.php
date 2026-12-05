<?php
// Страница «Трекер тренировок» без WordPress: ключи, очистка значений, пределы, Markdown-экспорт/импорт, предпросмотр.
// Запуск: php tools/workouts-unit.php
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

require __DIR__ . '/../plugin/office-core/includes/class-text.php';
require __DIR__ . '/../plugin/office-core/includes/class-sanitizer.php';
require __DIR__ . '/../plugin/office-core/includes/class-db.php';
require __DIR__ . '/../plugin/office-core/includes/class-tool-page.php';
require __DIR__ . '/../plugin/office-core/includes/class-tools.php';
require __DIR__ . '/../plugin/office-core/includes/tool-pages/class-workouts.php';

use Office\Core\Tool_Pages\Workouts;

function ok( bool $cond, string $msg ): void {
	if ( ! $cond ) {
		fwrite( STDERR, "FAIL: $msg\n" );
		exit( 1 );
	}
}

$page = new Workouts();
ok( 'workouts' === $page->key(), 'ключ по умолчанию workouts' );
ok( 'timer' === $page->icon(), 'значок по умолчанию timer' );

$dyn = new Workouts( 'workouts-ab12cd' );
ok( 'workouts-ab12cd' === $dyn->key(), 'динамический ключ сохраняется' );

// Валидация ключей.
foreach ( array( 'cfg.title', 'cfg.tab', 'cfg.icon', 'cfg.goal', 'cfg.step', 'cfg.rest', 'tpl.abcd', 'wkt.w1234', 'frz.2026-W07', 'body.b0001' ) as $k ) {
	ok( $page->valid_key( $k ), "ключ $k допустим" );
}
foreach ( array( 'cfg.unknown', 'tpl.ab', 'wkt.BAD', 'frz.2026-W00', 'frz.2026-W54', 'body.', 'other.1234' ) as $k ) {
	ok( ! $page->valid_key( $k ), "ключ $k отклоняется" );
}

// Настройки cfg.*.
ok( '4' === $page->clean_value( 'cfg.goal', '4' ), 'cfg.goal 4' );
ok( is_wp_error( $page->clean_value( 'cfg.goal', '0' ) ), 'cfg.goal 0 отклонён' );
ok( is_wp_error( $page->clean_value( 'cfg.goal', '15' ) ), 'cfg.goal 15 отклонён' );
ok( '2.5' === $page->clean_value( 'cfg.step', '2,5' ), 'cfg.step с запятой нормализуется' );
ok( is_wp_error( $page->clean_value( 'cfg.step', '3' ) ), 'cfg.step 3 отклонён' );
ok( '90' === $page->clean_value( 'cfg.rest', '90' ), 'cfg.rest 90' );
ok( is_wp_error( $page->clean_value( 'cfg.rest', '5' ) ), 'cfg.rest 5 отклонён' );

// Шаблон со всеми 4 форматами.
$tpl_json = (string) json_encode(
	array(
		'n' => 'Смешанная',
		'c' => 2,
		'o' => 0,
		'b' => array(
			array( 'n' => 'Жим', 'k' => 'wr', 'sets' => 3, 'w' => 40, 'p' => 10, 's' => '2.5' ),
			array( 'n' => 'Подтягивания', 'k' => 'rp', 'sets' => 3, 'p' => 8 ),
			array( 'n' => 'Планка', 'k' => 'tm', 'sets' => 2, 't' => 60 ),
			array( 'n' => 'Бег', 'k' => 'dt', 'sets' => 1, 'd' => 5.5, 't' => 1800 ),
		),
	),
	JSON_UNESCAPED_UNICODE
);
$clean_tpl = $page->clean_value( 'tpl.mix01', $tpl_json );
ok( is_string( $clean_tpl ), 'смешанный шаблон проходит проверку' );
ok( is_wp_error( $page->clean_value( 'tpl.bad01', '{"n":"X","b":[{"n":"A","k":"bad"}]}' ) ), 'неверный формат блока отклонён' );

// Тренировка со всеми 4 форматами, самочувствием, тегами и заметкой.
$wkt_json = (string) json_encode(
	array(
		'd'   => '2026-02-03',
		'n'   => 'Смешанная',
		'm'   => 55,
		'tpl' => 'mix01',
		'f'   => 'hard',
		'g'   => array( 'мало сна', 'натощак', 'мало сна' ),
		'x'   => 'Тяжело, но сделал всё.',
		'b'   => array(
			array( 'n' => 'Жим', 'k' => 'wr', 'sets' => array( array( 'w' => 42.5, 'r' => 10, 'ok' => 1 ) ) ),
			array( 'n' => 'Подтягивания', 'k' => 'rp', 'sets' => array( array( 'r' => 9, 'ok' => 1 ) ) ),
			array( 'n' => 'Планка', 'k' => 'tm', 'sets' => array( array( 't' => 75, 'ok' => 1 ) ) ),
			array( 'n' => 'Бег', 'k' => 'dt', 'sets' => array( array( 'd' => 5.2, 't' => 1650, 'ok' => 1 ) ) ),
		),
	),
	JSON_UNESCAPED_UNICODE
);
$clean_wkt = $page->clean_value( 'wkt.w0001', $wkt_json );
ok( is_string( $clean_wkt ), 'тренировка проходит проверку' );
$decoded_wkt = json_decode( $clean_wkt, true );
ok( 2 === count( $decoded_wkt['g'] ), 'дубли тегов схлопываются' );
ok( is_wp_error( $page->clean_value( 'wkt.w0002', '{"d":"2019-01-01","n":"Старая","m":30,"b":[]}' ) ), 'дата раньше 2020 отклонена' );
ok( is_wp_error( $page->clean_value( 'wkt.w0003', '{"d":"2026-02-03","n":"Тест","m":30,"f":"bad","b":[]}' ) ), 'неверное самочувствие отклонено' );

// Заморозка и замер тела.
ok( 'Отпуск' === $page->clean_value( 'frz.2026-W07', '  Отпуск  ' ), 'заморозка очищается' );
ok( '1' === $page->clean_value( 'frz.2026-W08', '' ), 'пустая заморозка даёт 1' );
$clean_body = $page->clean_value( 'body.b0001', '{"d":"2026-02-01","w":64.5,"wa":70}' );
ok( is_string( $clean_body ), 'замер тела проходит проверку' );
ok( is_wp_error( $page->clean_value( 'body.b0002', '{"d":"2026-02-01"}' ) ), 'пустой замер отклонён' );

// Лимит шаблонов.
$many = array();
for ( $i = 0; $i < Workouts::TPL_MAX + 1; $i++ ) {
	$many[ 'tpl.t' . str_pad( (string) $i, 4, '0', STR_PAD_LEFT ) ] = $clean_tpl;
}
ok( is_wp_error( $page->check_write( $many, array() ) ), 'превышение TPL_MAX отклоняется' );

// Экспорт и импорт Markdown (круговой проход).
$values = array(
	'cfg.goal'     => '3',
	'tpl.mix01'    => $clean_tpl,
	'wkt.w0001'    => $clean_wkt,
	'frz.2026-W07' => 'Отпуск',
	'body.b0001'   => $clean_body,
);
$md     = $page->export( $values, array( 'id' => 1, 'title' => 'Спорт' ) );
$parsed = $page->parse( $md );
ok( empty( $parsed['errors'] ), 'экспорт разбирается без ошибок' );
ok( count( $parsed['values'] ) === count( $values ), 'все ключи сохранились после экспорт→импорт' );
foreach ( $parsed['values'] as $k => $v ) {
	ok( $page->valid_key( $k ) && is_string( $page->clean_value( $k, $v ) ), "импортированный ключ $k валиден" );
}

// Предпросмотр describe().
$desc = $page->describe( 'wkt.w0001', $clean_wkt );
ok( 'Тренировка' === $desc[0] && str_contains( $desc[1], 'Смешанная' ), 'describe для тренировки работает' );
$desc_frz = $page->describe( 'frz.2026-W07', 'Отпуск' );
ok( str_contains( $desc_frz[0], '2026-W07' ) && 'Отпуск' === $desc_frz[1], 'describe для заморозки работает' );

echo "OK: workouts-unit\n";
