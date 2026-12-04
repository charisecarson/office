<?php
// Страница «Путь к цели» без WordPress: ключи, очистка значений, пределы, целостность (записи без цели, шаги без этапа), предпросмотр. php tools/goal-path-unit.php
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
// wp_kses здесь упрощённая подмена (настоящую очистку описания проверяет rest-goal-path.mjs на стенде).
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
			if ( '/' === $m[1] ) {
				return "</$tag>";
			}
			$attrs = '';
			if ( preg_match_all( '~([a-z-]+)="([^"]*)"~i', $m[3], $a, PREG_SET_ORDER ) ) {
				foreach ( $a as $x ) {
					if ( isset( $allowed[ $tag ][ strtolower( $x[1] ) ] ) ) {
						$attrs .= ' ' . strtolower( $x[1] ) . '="' . $x[2] . '"';
					}
				}
			}
			return "<$tag$attrs>";
		},
		$html
	);
}

require __DIR__ . '/../plugin/office-core/includes/class-text.php';
require __DIR__ . '/../plugin/office-core/includes/class-sanitizer.php';
require __DIR__ . '/../plugin/office-core/includes/class-db.php';
require __DIR__ . '/../plugin/office-core/includes/class-tool-page.php';
require __DIR__ . '/../plugin/office-core/includes/class-tools.php';
require __DIR__ . '/../plugin/office-core/includes/tool-pages/class-goal-path.php';
require __DIR__ . '/../plugin/office-core/includes/tool-pages/class-goal-path-two.php';
require __DIR__ . '/../plugin/office-core/includes/class-step-links.php';

use Office\Core\Step_Links;
use Office\Core\Tool_Pages\Goal_Path;
use Office\Core\Tool_Pages\Goal_Path_Two;

$total = 0;
$fail  = 0;
function ok( string $name, bool $cond, $info = null ): void {
	global $total, $fail;
	++$total;
	if ( ! $cond ) {
		++$fail;
		echo "ПРОВАЛ: $name" . ( null !== $info ? ' ' . var_export( $info, true ) : '' ) . "\n";
	}
}

$page  = new Goal_Path();
$today = gmdate( 'Y-m-d' );

ok( 'ключ и название', 'goal-path' === $page->key() && 'Путь к цели' === $page->title() );
ok( 'ключ страницы подходит реестру', 1 === preg_match( '/^[a-z][a-z0-9-]{1,39}$/D', $page->key() ) );

// Второй путь: тот же код, свой ключ и название; проверки общие.
$two = new Goal_Path_Two();
ok( 'второй путь: ключ и название', 'goal-path-2' === $two->key() && 'Путь к цели 2' === $two->title() && 1 === preg_match( '/^[a-z][a-z0-9-]{1,39}$/D', $two->key() ) );
ok( 'второй путь: наследует первый, ключи и значок те же', $two instanceof Goal_Path && $two->icon() === $page->icon() && $two->valid_key( 'step.abcd.efgh' ) && ! $two->valid_key( 'step.abcd' ) );
ok( 'второй путь: те же пределы значений', is_wp_error( $two->clean_value( 'cfg.title', str_repeat( 'я', 121 ) ) ) && ! is_wp_error( $two->clean_value( 'cfg.title', str_repeat( 'я', 120 ) ) ) );

// Ссылки шагов на дела календаря: у первого пути прежние, у второго с «@2».
ok( 'ссылка первого пути не изменилась', '7.stgabcd.stpabcd' === Step_Links::ref( 7, 'stgabcd', 'stpabcd' ) && '7.stgabcd.stpabcd' === Step_Links::ref( 7, 'stgabcd', 'stpabcd', 'goal-path' ) );
ok( 'ссылка второго пути с «@2»', '7.stgabcd.stpabcd@2' === Step_Links::ref( 7, 'stgabcd', 'stpabcd', 'goal-path-2' ) );
ok( 'разбор прежней ссылки', array( 7, 'stgabcd', 'stpabcd', 'goal-path' ) === Step_Links::parse( '7.stgabcd.stpabcd' ) );
ok( 'разбор ссылки второго пути', array( 7, 'stgabcd', 'stpabcd', 'goal-path-2' ) === Step_Links::parse( '7.stgabcd.stpabcd@2' ) );
ok( 'ссылка динамического пути', '7.stgabcd.stpabcd@abc123' === Step_Links::ref( 7, 'stgabcd', 'stpabcd', 'goal-path-abc123' ) );
ok( 'разбор ссылки динамического пути', array( 7, 'stgabcd', 'stpabcd', 'goal-path-abc123' ) === Step_Links::parse( '7.stgabcd.stpabcd@abc123' ) );
foreach ( array( '7.stgabcd.stpabcd@BAD', '7.stgabcd.stpabcd@a_b', '7.stgabcd.stpabcd@', '7.stgabcd.stpabcd@' . str_repeat( 'a', 31 ), '7.stgabcd@2', '@2', "7.stgabcd.stpabcd@2\n", '7.stgabcd.stpabcd@2@2', '0.stgabcd.stpabcd@2', '' ) as $bad ) {
	ok( 'ссылка не того вида: ' . json_encode( $bad ), null === Step_Links::parse( $bad ) );
}
ok( 'ссылки двух путей с одними идентификаторами разные', Step_Links::ref( 7, 'stgabcd', 'stpabcd' ) !== Step_Links::ref( 7, 'stgabcd', 'stpabcd', 'goal-path-2' ) );
ok( 'ссылка помещается в step_ref (64)', strlen( Step_Links::ref( 2147483647, str_repeat( 'a', 16 ), str_repeat( 'b', 16 ), 'goal-path-2' ) ) <= 64 );

// Ключи.
foreach ( array( 'cfg.title', 'cfg.goal', 'goal.abcd', 'stage.a1b2c3d4', 'step.abcd.efgh', 'log.abcd.efgh1234', 'goal.' . str_repeat( 'a', 16 ) ) as $k ) {
	ok( "ключ подходит: $k", $page->valid_key( $k ) );
}
foreach ( array( 'cfg.x', 'goal', 'goal.abc', 'goal.ABCD', 'goal.' . str_repeat( 'a', 17 ), 'step.abcd', 'log.abcd', "goal.abcd\n", 'goal.ab-cd', 'x.abcd', 'log.abcd.efgh.ijkl', '', "cfg.title\n" ) as $k ) {
	ok( 'ключ не подходит: ' . json_encode( $k ), ! $page->valid_key( $k ) );
}

// Название и формулировка.
ok( 'название обрезает пробелы', 'Путь' === $page->clean_value( 'cfg.title', "  Путь \n" ) );
ok( 'пустое название — ошибка', is_wp_error( $page->clean_value( 'cfg.title', '   ' ) ) );
ok( 'название 121 знак — ошибка', is_wp_error( $page->clean_value( 'cfg.title', str_repeat( 'я', 121 ) ) ) );
ok( 'название 120 знаков', ! is_wp_error( $page->clean_value( 'cfg.title', str_repeat( 'я', 120 ) ) ) );
ok( 'формулировка хранит переносы', "а\nб" === $page->clean_value( 'cfg.goal', "а\nб" ) );
ok( 'формулировка 1001 — ошибка', is_wp_error( $page->clean_value( 'cfg.goal', str_repeat( 'я', 1001 ) ) ) );

// Цель.
$goal = static fn( array $over = array() ): string => json_encode(
	array_merge(
		array(
			'n' => 'Заказы за месяц',
			't' => 10,
			'u' => 'заказов',
			'p' => 'm',
			'c' => 2,
			'o' => 1,
		),
		$over
	),
	JSON_UNESCAPED_UNICODE
);
$good = $page->clean_value( 'goal.abcd', $goal() );
ok( 'цель принимается', is_string( $good ), $good );
ok( 'цель в каноническом виде', is_string( $good ) && json_decode( $good, true ) === array(
	'n' => 'Заказы за месяц',
	't' => 10,
	'u' => 'заказов',
	'p' => 'm',
	's' => '',
	'e' => '',
	'c' => 2,
	'o' => 1,
), $good );
ok( 'повторная очистка не меняет', $good === $page->clean_value( 'goal.abcd', (string) $good ) );
ok( 'число строкой из цифр принимается', is_string( $page->clean_value( 'goal.abcd', $goal( array( 't' => '25' ) ) ) ) );
foreach ( array(
	'без названия'          => array( 'n' => '  ' ),
	'название 81 знак'      => array( 'n' => str_repeat( 'я', 81 ) ),
	'единица 21 знак'       => array( 'u' => str_repeat( 'я', 21 ) ),
	'цель 0'                => array( 't' => 0 ),
	'цель больше предела'   => array( 't' => 10000000 ),
	'цель дробная'          => array( 't' => 1.5 ),
	'цель отрицательная'    => array( 't' => -3 ),
	'цель — текст'          => array( 't' => '1e3' ),
	'период неизвестный'    => array( 'p' => 'y' ),
	'цвет 0'                => array( 'c' => 0 ),
	'цвет 7'                => array( 'c' => 7 ),
	'свой период без дат'   => array( 'p' => 'c' ),
	'начало позже конца'    => array(
		'p' => 'c',
		's' => '2026-12-10',
		'e' => '2026-12-01',
	),
	'не дата'               => array(
		'p' => 'c',
		's' => '2026-02-30',
		'e' => '2026-03-05',
	),
	'до 2020 года'          => array(
		'p' => 'c',
		's' => '2019-12-31',
		'e' => '2020-01-05',
	),
	'период 1100 дней'      => array(
		'p' => 'c',
		's' => '2026-01-01',
		'e' => '2029-01-05',
	),
) as $name => $over ) {
	ok( "цель: $name — ошибка", is_wp_error( $page->clean_value( 'goal.abcd', $goal( $over ) ) ) );
}
$custom = $page->clean_value(
	'goal.abcd',
	$goal(
		array(
			'p' => 'c',
			's' => '2026-12-01',
			'e' => '2026-12-31',
		)
	)
);
ok( 'свой период принимается', is_string( $custom ) && '2026-12-01' === json_decode( $custom, true )['s'] );
$month = $page->clean_value(
	'goal.abcd',
	$goal(
		array(
			's' => '2026-12-01',
			'e' => 'мусор',
		)
	)
);
ok( 'даты месяца и недели сбрасываются', is_string( $month ) && '' === json_decode( $month, true )['s'] && '' === json_decode( $month, true )['e'] );
ok( 'не объект — ошибка', is_wp_error( $page->clean_value( 'goal.abcd', '[1,2]' ) ) && is_wp_error( $page->clean_value( 'goal.abcd', 'мусор' ) ) );
$html = $page->clean_value( 'goal.abcd', $goal( array( 'n' => "<img src=x onerror=alert(1)>\u{202E}\n  Имя" ) ) );
ok( 'разметка остаётся текстом, невидимое и переносы убраны', is_string( $html ) && '<img src=x onerror=alert(1)> Имя' === json_decode( $html, true )['n'], $html );

// Этап и шаг.
$stage = $page->clean_value( 'stage.s001', json_encode( array( 't' => ' Подготовка ', 'o' => 1 ), JSON_UNESCAPED_UNICODE ) );
ok( 'этап принимается', is_string( $stage ) && 'Подготовка' === json_decode( $stage, true )['t'] );
ok( 'этап без названия — ошибка', is_wp_error( $page->clean_value( 'stage.s001', '{"t":"","o":1}' ) ) );
ok( 'название этапа 101 знак — ошибка', is_wp_error( $page->clean_value( 'stage.s001', json_encode( array( 't' => str_repeat( 'я', 101 ), 'o' => 1 ), JSON_UNESCAPED_UNICODE ) ) ) );
$step = $page->clean_value( 'step.s001.t001', '{"t":"Позвонить","o":2,"d":1}' );
ok( 'шаг принимается', is_string( $step ) && 1 === json_decode( $step, true )['d'], $step );
ok( 'название вкладки принимается и обрезает пробелы', 'Моя цель' === $page->clean_value( 'cfg.tab', "  Моя цель \n" ) );
ok( 'срок плана: начало и конец принимаются', '2026-08-01' === $page->clean_value( 'cfg.start', '2026-08-01' ) && '2026-11-30' === $page->clean_value( 'cfg.end', '2026-11-30' ) );
ok( 'срок плана: ключи cfg.start и cfg.end подходят странице', $page->valid_key( 'cfg.start' ) && $page->valid_key( 'cfg.end' ) );
foreach ( array( '2026-02-30', '2019-12-31', '2026-8-1', '2026-08-01 ', "2026-08-01\n", '', 'завтра', '2026-08-01T00:00' ) as $bad ) {
	ok( 'срок плана: «' . trim( $bad ) . '» — ошибка', is_wp_error( $page->clean_value( 'cfg.start', $bad ) ) && is_wp_error( $page->clean_value( 'cfg.end', $bad ) ) );
}
ok( 'название вкладки 31 знак — ошибка', is_wp_error( $page->clean_value( 'cfg.tab', str_repeat( 'я', 31 ) ) ) );
ok( 'отметка шага true из JSON — ошибка (нужно 0 или 1)', is_wp_error( $page->clean_value( 'step.s001.t001', '{"t":"а","o":1,"d":true}' ) ) );
ok( 'отметка 2 — ошибка', is_wp_error( $page->clean_value( 'step.s001.t001', '{"t":"а","o":1,"d":2}' ) ) );
ok( 'шаг 201 знак — ошибка', is_wp_error( $page->clean_value( 'step.s001.t001', json_encode( array( 't' => str_repeat( 'я', 201 ), 'o' => 1, 'd' => 0 ), JSON_UNESCAPED_UNICODE ) ) ) );
ok( 'порядок больше предела — ошибка', is_wp_error( $page->clean_value( 'stage.s001', '{"t":"а","o":100000}' ) ) );

// Запись результата.
ok( 'запись принимается', "$today 5" === $page->clean_value( 'log.abcd.l001', "$today 5" ) );
ok( 'запись 2020-01-01', '2020-01-01 1' === $page->clean_value( 'log.abcd.l001', '2020-01-01 1' ) );
foreach ( array( "$today 0", "$today 05", "$today 10000000", "$today -1", "$today 1.5", '2019-12-31 1', '2026-02-30 1', gmdate( 'Y-m-d', time() + 5 * 86400 ) . ' 1', "$today", "$today  5", "$today 5 ", "$today 5\n", '5 2026-11-11', '' ) as $v ) {
	ok( 'запись не принимается: ' . json_encode( $v ), is_wp_error( $page->clean_value( 'log.abcd.l001', $v ) ) );
}
ok( 'запись на завтра (часовые пояса) принимается', ! is_wp_error( $page->clean_value( 'log.abcd.l001', gmdate( 'Y-m-d', time() + 86400 ) . ' 3' ) ) );
ok( 'неизвестный ключ — ошибка', is_wp_error( $page->clean_value( 'zzz', '1' ) ) );

// Пределы и целостность.
$keys = static function ( array $list ): array {
	return $list;
};
$base = array( 'goal.g001', 'stage.s001', 'log.g001.l001', 'step.s001.t001' );
ok( 'запись целей без ошибок', null === $page->check_write( array( 'goal.g002' => '{}' ), $base ) );
ok( 'запись без цели отклоняется', is_wp_error( $page->check_write( array( 'log.g999.l001' => "$today 1" ), $base ) ) );
ok( 'запись вместе с новой целью проходит', null === $page->check_write(
	array(
		'goal.g999'     => '{}',
		'log.g999.l001' => "$today 1",
	),
	$base
) );
ok( 'удалить цель с оставшимися записями нельзя', is_wp_error( $page->check_write( array( 'goal.g001' => null ), $base ) ) );
ok( 'удалить цель вместе с записями можно', null === $page->check_write(
	array(
		'log.g001.l001' => null,
		'goal.g001'     => null,
	),
	$base
) );
ok( 'шаг без этапа отклоняется', is_wp_error( $page->check_write( array( 'step.s999.t001' => '{}' ), $base ) ) );
ok( 'удалить этап с шагами нельзя', is_wp_error( $page->check_write( array( 'stage.s001' => null ), $base ) ) );
ok( 'удалить этап вместе с шагами можно', null === $page->check_write(
	array(
		'step.s001.t001' => null,
		'stage.s001'     => null,
	),
	$base
) );

$many = static function ( string $prefix, int $n ): array {
	$out = array();
	for ( $i = 0; $i < $n; $i++ ) {
		$out[] = $prefix . base_convert( (string) ( 100000 + $i ), 10, 36 );
	}
	return $out;
};
ok( '10 целей можно', null === $page->check_write( array(), $many( 'goal.', 10 ) ) );
ok( '11 целей нельзя', is_wp_error( $page->check_write( array(), $many( 'goal.', 11 ) ) ) );
ok( 'нельзя добавить одиннадцатую цель', is_wp_error( $page->check_write( array( 'goal.zzzz' => '{}' ), $many( 'goal.', 10 ) ) ) );
ok( 'правка десятой цели проходит', null === $page->check_write( array( 'goal.' . base_convert( '100000', 10, 36 ) => '{}' ), $many( 'goal.', 10 ) ) );
ok( '30 этапов можно, 31 нельзя', null === $page->check_write( array(), $many( 'stage.', 30 ) ) && is_wp_error( $page->check_write( array(), $many( 'stage.', 31 ) ) ) );
$steps = array( 'stage.s001' );
foreach ( $many( '', 400 ) as $id ) {
	$steps[] = 'step.s001.' . $id;
}
ok( '400 шагов можно', null === $page->check_write( array(), $steps ) );
ok( '401 шаг нельзя', is_wp_error( $page->check_write( array( 'step.s001.zzzz' => '{}' ), $steps ) ) );
$logs = array( 'goal.g001' );
foreach ( $many( '', 1500 ) as $id ) {
	$logs[] = 'log.g001.' . $id;
}
ok( '1500 записей можно', null === $page->check_write( array(), $logs ) );
ok( '1501 запись нельзя', is_wp_error( $page->check_write( array( 'log.g001.zzzz' => "$today 1" ), $logs ) ) );
ok( 'запись другой цели при 1500 у первой можно', null === $page->check_write(
	array(
		'goal.g002'     => '{}',
		'log.g002.l001' => "$today 1",
	),
	$logs
) );
ok( 'удаление при переполнении освобождает место', null === $page->check_write(
	array(
		'log.g001.' . $many( '', 1 )[0] => null,
		'log.g001.zzzz'                 => "$today 1",
	),
	$logs
) );

// Предпросмотр и выгрузка.
ok( 'описание цели', array( 'Цель', 'Заказы за месяц: 10 заказов' ) === $page->describe( 'goal.abcd', (string) $good ), $page->describe( 'goal.abcd', (string) $good ) );
ok( 'описание записи', array( 'Запись цели abcd', "$today: +5" ) === $page->describe( 'log.abcd.l001', "$today 5" ) );
ok( 'описание шага', array( 'Шаг', 'Позвонить (выполнен)' ) === $page->describe( 'step.s001.t001', (string) $step ) );

$project = array(
	'id'    => 5,
	'title' => 'Проект',
);
$out     = $page->export(
	array(
		'goal.abcd'     => (string) $good,
		'log.abcd.l001' => "$today 5",
	),
	$project
);
$parsed  = $page->parse( $out );
ok( 'выгрузка и разбор возвращают те же значения', array(
	'goal.abcd'     => (string) $good,
	'log.abcd.l001' => "$today 5",
) === $parsed['values'] && array() === $parsed['errors'], $parsed );

// Описание шага (решение № 845): одно необязательное поле x, прежние «Зачем» и «Как» склеиваются в него.
$st = $page->clean_value( 'step.abcd.efgh', '{"t":"а","o":1,"d":0,"x":"<p>Текст <strong>жирный</strong></p><script>alert(1)</script><p onclick=\"a()\">б</p>"}' );
$sd = is_string( $st ) ? json_decode( $st, true ) : array();
ok( 'описание очищается санитайзером заметок', is_string( $st ) && false === strpos( $st, 'script' ) && false === strpos( $st, 'onclick' ) && false !== strpos( $sd['x'] ?? '', '<strong>жирный</strong>' ), $st );
ok( 'пустое описание не хранится', '{"t":"а","o":1,"d":0}' === $page->clean_value( 'step.abcd.efgh', '{"t":"а","o":1,"d":0,"x":"<p></p>"}' ) );
ok( 'описание длиннее предела — ошибка', is_wp_error( $page->clean_value( 'step.abcd.efgh', '{"t":"а","o":1,"d":0,"x":"<p>' . str_repeat( 'я', 6600 ) . '</p>"}' ) ) );
ok( 'описание не строка — ошибка', is_wp_error( $page->clean_value( 'step.abcd.efgh', '{"t":"а","o":1,"d":0,"x":5}' ) ) );
$st = $page->clean_value( 'step.abcd.efgh', '{"t":"а","o":1,"d":0,"w":"  Зачем <b>это</b>\u0007 ","k":"Как"}' );
$sd = is_string( $st ) ? json_decode( $st, true ) : array();
ok( 'прежние зачем и как склеиваются в описание и не хранятся отдельно', ! isset( $sd['w'] ) && ! isset( $sd['k'] ) && '<p><strong>Зачем:</strong> Зачем &lt;b&gt;это&lt;/b&gt;</p><p><strong>Как:</strong> Как</p>' === ( $sd['x'] ?? '' ), $st );
ok( 'зачем длиннее 1000 — ошибка', is_wp_error( $page->clean_value( 'step.abcd.efgh', '{"t":"а","o":1,"d":0,"w":"' . str_repeat( 'я', 1001 ) . '"}' ) ) );
ok( 'зачем не строка — ошибка', is_wp_error( $page->clean_value( 'step.abcd.efgh', '{"t":"а","o":1,"d":0,"k":5}' ) ) );
$task = array( 'title' => 'Составить список тем' );
$why  = '<p><strong>Зачем:</strong> проверить спрос</p><p><strong>Как:</strong> выбрать темы</p>';
$vals = array( 1 => '{"t":"Составить список тем","o":1,"d":0,"x":"' . $why . '"}' );
$src  = array( 'values' => array( 'step.abcd.efgh' => $vals[1], 'step.abcd.ijkl' => '{"t":"Своя","o":2,"d":1}' ) );
$key  = 'step.abcd.efgh';
$cur0 = '{"t":"' . $task['title'] . '","o":1,"d":1}';
$fill = $page->import_fill( $key, $cur0, $vals[1] );
$fd   = json_decode( (string) $fill, true );
ok( 'пустое описание дополняется, отметка остаётся', is_array( $fd ) && 1 === $fd['d'] && $why === $fd['x'], $fill );
$cur1 = '{"t":"' . $task['title'] . '","o":1,"d":1,"x":"<p>Моё</p>"}';
ok( 'заполненное описание без «Заменить» не меняется', null === $page->import_fill( $key, $cur1, $vals[1] ) );
$cur2 = '{"t":"' . $task['title'] . '","o":1,"d":1,"w":"Моё"}';
ok( 'шаг со старым «Зачем» считается с описанием и не дополняется', null === $page->import_fill( $key, $cur2, $vals[1] ) );
ok( 'нечего дополнять — null', null === $page->import_fill( $key, $vals[1], $vals[1] ) );
ok( 'не шаг — null', null === $page->import_fill( 'cfg.title', 'а', 'б' ) );
$rep = json_decode( $page->import_replace( $key, $cur1, '{"t":"' . $task['title'] . '","o":1,"d":0}' ), true );
ok( '«Заменить» без описания в тексте не стирает описание', '<p>Моё</p>' === $rep['x'] && 0 === $rep['d'], $rep );
$rep = json_decode( $page->import_replace( $key, $cur1, $vals[1] ), true );
ok( '«Заменить» меняет заполненное описание', $why === $rep['x'], $rep );
$exp = $page->parse( $page->export( array( $key => (string) $fill ), $project ) );
ok( 'выгрузка и импорт шага с описанием обратимы', array( $key => (string) $fill ) === $exp['values'], $exp );
$d = $page->describe( $key, (string) $fill );
ok( 'предпросмотр отмечает описание', false !== strpos( $d[1], 'есть описание' ), $d );

echo "Проверок: $total, провалов: $fail\n";
exit( $fail ? 1 : 0 );
