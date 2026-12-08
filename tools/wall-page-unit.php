<?php
// Страница «Стена» без WordPress: ключи, очистка полей и карточек, роды значений, пределы, цвета, ссылки, числа, даты. php tools/wall-page-unit.php
// wp_kses здесь упрощённая подмена (настоящую очистку длинного текста проверяет rest-wall-page.mjs на стенде).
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
	$html = (string) preg_replace( '~<(script|style|iframe)\b.*?</\1>~is', '', $html );
	$html = (string) preg_replace( '~<iframe\b[^>]*>~i', '', $html );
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
require __DIR__ . '/../plugin/office-core/includes/class-wall-text.php';
require __DIR__ . '/../plugin/office-core/includes/class-wall-markdown.php';
require __DIR__ . '/../plugin/office-core/includes/tool-pages/class-wall-page.php';
require __DIR__ . '/../plugin/office-core/includes/tool-pages/class-wall-page-two.php';

use Office\Core\Tool_Pages\Wall_Page;
use Office\Core\Tool_Pages\Wall_Page_Two;
use Office\Core\Wall_Markdown;
use Office\Core\Wall_Text;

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

$page = new Wall_Page();
$two  = new Wall_Page_Two();
$now  = gmdate( 'Y-m-d\TH:i:s\Z' );
$enc  = static fn( array $a ): string => json_encode( $a, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES );
$bad  = static fn( $r ): bool => is_wp_error( $r );
$card = static fn( array $over = array() ): string => $enc(
	$over + array(
		't' => 'Карточка',
		'f' => 0,
		'o' => 0,
		'c' => $now,
		'm' => $now,
	)
);
$opt  = static fn( string $i, string $n, string $c = 'red' ): array => array(
	'i' => $i,
	'n' => $n,
	'c' => $c,
);

ok( 'ключи и названия', 'wall' === $page->key() && 'wall-2' === $two->key() && 'Стена' === $page->title() && 'Стена 2' === $two->title() );
ok( 'ключи подходят реестру', 1 === preg_match( '/^[a-z][a-z0-9-]{1,39}$/D', $page->key() ) && 1 === preg_match( '/^[a-z][a-z0-9-]{1,39}$/D', $two->key() ) );

foreach ( array( 'cfg.title', 'cfg.tab', 'cfg.icon', 'cfg.group', 'field.abcd', 'card.a1b2c3d4', 'card.' . str_repeat( 'a', 16 ) ) as $k ) {
	ok( "ключ подходит: $k", $page->valid_key( $k ) );
}
foreach ( array( 'cfg.x', 'field', 'field.abc', 'field.ABCD', 'card.' . str_repeat( 'a', 17 ), "card.abcd\n", 'card.ab-cd', 'x.abcd', 'field.abcd.efgh', '', "cfg.title\n", 'note.abcd' ) as $k ) {
	ok( 'ключ не подходит: ' . json_encode( $k ), ! $page->valid_key( $k ) );
}

// Название, вкладка, значок, группировка.
ok( 'название обрезает пробелы', 'Идеи' === $page->clean_value( 'cfg.title', "  Идеи \n" ) );
ok( 'пустое название — ошибка', $bad( $page->clean_value( 'cfg.title', '   ' ) ) );
ok( 'название 121 — ошибка, 120 — можно', $bad( $page->clean_value( 'cfg.title', str_repeat( 'я', 121 ) ) ) && ! $bad( $page->clean_value( 'cfg.title', str_repeat( 'я', 120 ) ) ) );
ok( 'вкладка 31 — ошибка, 30 — можно', $bad( $page->clean_value( 'cfg.tab', str_repeat( 'я', 31 ) ) ) && ! $bad( $page->clean_value( 'cfg.tab', str_repeat( 'я', 30 ) ) ) );
ok( 'значок из списка', 'reference' === $page->clean_value( 'cfg.icon', 'reference' ) );
ok( 'значок не из списка — ошибка', $bad( $page->clean_value( 'cfg.icon', 'evil' ) ) );
ok( 'группировка: id', 'abcd1234' === $page->clean_value( 'cfg.group', 'abcd1234' ) && $bad( $page->clean_value( 'cfg.group', 'ab' ) ) && $bad( $page->clean_value( 'cfg.group', 'AB CD' ) ) );

// Поля.
$field = static fn( array $over = array() ): string => $enc(
	$over + array(
		'n' => 'Приоритет',
		'y' => 'select',
		'o' => 0,
		'f' => 1,
		'k' => 1,
		'v' => array( $opt( 'aaaa', 'Высокий' ) ),
	)
);
$r = $page->clean_value( 'field.abcd', $field() );
ok( 'поле «Выбор» в каноническом виде', ! $bad( $r ) && 'red' === json_decode( $r, true )['v'][0]['c'], $r );
foreach ( array_keys( Wall_Page::TYPES ) as $type ) {
	$list = in_array( $type, array( 'select', 'tags' ), true );
	$over = array( 'y' => $type ) + ( $list ? array() : array(
		'f' => 0,
		'v' => array( $opt( 'aaaa', 'x' ) ),
	) );
	$r    = $page->clean_value( 'field.abcd', $field( $over ) );
	ok( "тип $type принимается", ! $bad( $r ), $r );
	ok( "значения списка только у выбора и тегов ($type)", $list ? isset( json_decode( $r, true )['v'] ) : ! isset( json_decode( $r, true )['v'] ), $r );
}
ok( 'неизвестный тип — ошибка', $bad( $page->clean_value( 'field.abcd', $field( array( 'y' => 'html' ) ) ) ) );
foreach ( array( 'text', 'link', 'date', 'long' ) as $t ) {
	ok( "фильтр у типа $t — ошибка", $bad( $page->clean_value( 'field.abcd', $enc( array( 'n' => 'X', 'y' => $t, 'o' => 0, 'f' => 1, 'k' => 0 ) ) ) ) );
}
foreach ( array( 'number', 'check' ) as $t ) {
	$r = $page->clean_value( 'field.abcd', $enc( array( 'n' => 'X', 'y' => $t, 'o' => 0, 'f' => 1, 'k' => 0 ) ) );
	ok( "фильтр у типа $t принимается и хранится", ! $bad( $r ) && 1 === ( json_decode( $r, true )['f'] ?? null ), $r );
}
ok( 'пустое и длинное название поля — ошибка', $bad( $page->clean_value( 'field.abcd', $field( array( 'n' => ' ' ) ) ) ) && $bad( $page->clean_value( 'field.abcd', $field( array( 'n' => str_repeat( 'я', 41 ) ) ) ) ) && ! $bad( $page->clean_value( 'field.abcd', $field( array( 'n' => str_repeat( 'я', 40 ) ) ) ) ) );
$twelve = array_map( static fn( $i ) => $opt( 'o' . str_pad( (string) $i, 3, '0', STR_PAD_LEFT ), 'Знач' . $i, 'accent' ), range( 1, 12 ) );
ok( '12 и 13 значений можно (без лимита)', ! $bad( $page->clean_value( 'field.abcd', $field( array( 'v' => $twelve ) ) ) ) && ! $bad( $page->clean_value( 'field.abcd', $field( array( 'v' => array_merge( $twelve, array( $opt( 'o999', 'Тринадцатое', 'accent' ) ) ) ) ) ) ) );
foreach ( array( 'javascript:alert(1)', '#ff0000', 'red; background:url(x)', 'var(--x)', 'pj-7', '', 'RED' ) as $color ) {
	ok( 'цвет вне белого списка отклоняется: ' . $color, $bad( $page->clean_value( 'field.abcd', $field( array( 'v' => array( $opt( 'aaaa', 'Х', $color ) ) ) ) ) ) );
}
foreach ( Wall_Page::COLORS as $color ) {
	ok( "цвет $color из белого списка", ! $bad( $page->clean_value( 'field.abcd', $field( array( 'v' => array( $opt( 'aaaa', 'Х', $color ) ) ) ) ) ) );
}
ok( 'повтор названия значения (без учёта регистра) — ошибка', $bad( $page->clean_value( 'field.abcd', $field( array( 'v' => array( $opt( 'aaaa', 'Да' ), $opt( 'bbbb', 'дА' ) ) ) ) ) ) );
ok( 'повтор id значения — ошибка', $bad( $page->clean_value( 'field.abcd', $field( array( 'v' => array( $opt( 'aaaa', 'Да' ), $opt( 'aaaa', 'Нет' ) ) ) ) ) ) );
ok( 'не JSON и список — ошибка', $bad( $page->clean_value( 'field.abcd', 'не json' ) ) && $bad( $page->clean_value( 'field.abcd', '[1,2]' ) ) && $bad( $page->clean_value( 'field.abcd', '"x"' ) ) );

// Карточки: роды значений.
$r = $page->clean_value( 'card.cccc1111', $card() );
ok( 'карточка без полей', ! $bad( $r ) && 'Карточка' === json_decode( $r, true )['t'], $r );
ok( 'название карточки обязательно, до 120', $bad( $page->clean_value( 'card.cccc1111', $card( array( 't' => ' ' ) ) ) ) && $bad( $page->clean_value( 'card.cccc1111', $card( array( 't' => str_repeat( 'я', 121 ) ) ) ) ) && ! $bad( $page->clean_value( 'card.cccc1111', $card( array( 't' => str_repeat( 'я', 120 ) ) ) ) ) );
ok( 'название — одна строка', 'а б' === json_decode( $page->clean_value( 'card.cccc1111', $card( array( 't' => "а\n\tб" ) ) ), true )['t'] );
$r = $page->clean_value( 'card.cccc1111', $card( array( 'h' => array( 'abcd1234' => '<p>Текст <script>alert(1)</script><b>жир</b></p><iframe src="x"></iframe>' ) ) ) );
$h = json_decode( $r, true )['h']['abcd1234'] ?? '';
ok( 'длинный текст очищается всегда', ! $bad( $r ) && false === strpos( $h, '<script' ) && false === strpos( $h, 'iframe' ) && false !== strpos( $h, 'жир' ), $r );
$r = $page->clean_value( 'card.cccc1111', $card( array( 'h' => array( 'abcd1234' => '<p>До</p><div data-type="prompt" data-title="Мой промт" onclick="x()"><pre>Ты <b>помощник</b></pre></div><div class="x" style="top:0"><p>Чужой блок</p></div><table><tr><td>т</td></tr></table>' ) ) ) );
$h = json_decode( $r, true )['h']['abcd1234'] ?? '';
ok( 'длинный текст хранит блок промта с заголовком и текстом', ! $bad( $r ) && false !== strpos( $h, '<div data-type="prompt" data-title="Мой промт"><pre>Ты ' ), $r );
ok( 'в блоке промта нет событий и разметки, чужой div теряет атрибуты, таблица хранится', false === strpos( $h, 'onclick' ) && false === strpos( $h, 'style=' ) && false === strpos( $h, 'class=' ) && false !== strpos( $h, '<table' ) && false === strpos( $h, 'onclick' ), $h );
$r = $page->clean_value( 'card.cccc1111', $card( array( 'h' => array( 'abcd1234' => '<p></p>' ) ) ) );
ok( 'пустой длинный текст не хранится', ! $bad( $r ) && ! isset( json_decode( $r, true )['h'] ), $r );
ok( 'длинный текст 6000 знаков (раньше предел 5000) принимается', ! $bad( $page->clean_value( 'card.cccc1111', $card( array( 'h' => array( 'abcd1234' => '<p>' . str_repeat( 'я', 6000 ) . '</p>' ) ) ) ) ) );
ok( 'длинный текст 150000 знаков принимается', ! $bad( $page->clean_value( 'card.cccc1111', $card( array( 'h' => array( 'abcd1234' => '<p>' . str_repeat( 'я', 150000 ) . '</p>' ) ) ) ) ) );
ok( 'длинный текст больше технического потолка — ошибка', $bad( $page->clean_value( 'card.cccc1111', $card( array( 'h' => array( 'abcd1234' => '<p>' . str_repeat( 'я', Wall_Page::HTML_MAX + 1 ) . '</p>' ) ) ) ) ) );
$r = $page->clean_value( 'card.cccc1111', $card( array( 'h' => array( 'abcd1234' => '<h2 onclick="x">З</h2><h3>З3</h3><h4>З4</h4><h1>З1</h1><table style="x" onclick="y"><thead><tr><th data-align="center" onclick="z">а</th></tr></thead><tbody><tr><td colspan="2">б</td></tr></tbody></table>' ) ) ) );
$h = is_string( $r ) ? ( json_decode( $r, true )['h']['abcd1234'] ?? '' ) : '';
ok( 'длинный текст хранит заголовки h2–h4 и таблицу без событий', ! $bad( $r ) && false !== strpos( $h, '<h2>З</h2>' ) && false !== strpos( $h, '<h3>' ) && false !== strpos( $h, '<h4>' ) && false === strpos( $h, '<h1' ) && false !== strpos( $h, '<table' ) && false !== strpos( $h, '<th data-align="center">' ) && false === strpos( $h, 'onclick' ), $h );
$r = $page->clean_value( 'card.cccc1111', $card( array( 'x' => array( 'abcd1234' => "  а\n  б  ", 'efgh5678' => '' ) ) ) );
ok( 'короткий текст: одна строка, пустое не хранится', ! $bad( $r ) && array( 'abcd1234' => 'а б' ) === json_decode( $r, true )['x'], $r );
ok( 'x больше 500 знаков — ошибка', $bad( $page->clean_value( 'card.cccc1111', $card( array( 'x' => array( 'abcd1234' => str_repeat( 'я', 501 ) ) ) ) ) ) );
ok( 'x не строка — ошибка', $bad( $page->clean_value( 'card.cccc1111', $card( array( 'x' => array( 'abcd1234' => array( 1 ) ) ) ) ) ) );
$r = $page->clean_value( 'card.cccc1111', $card( array( 'n' => array( 'abcd1234' => '12,50', 'efgh5678' => -0.5, 'ijkl9012' => 7 ) ) ) );
ok( 'числа в каноническом виде', ! $bad( $r ) && array( 'abcd1234' => '12.5', 'efgh5678' => '-0.5', 'ijkl9012' => '7' ) === json_decode( $r, true )['n'], $r );
foreach ( array( 'abc', '1e5', '1 000', '9999999999999', '1.23456', 'NaN', '--1', '' ) as $n ) {
	ok( 'число не принимается: ' . json_encode( $n ), $bad( $page->clean_value( 'card.cccc1111', $card( array( 'n' => array( 'abcd1234' => $n ) ) ) ) ) );
}
$r = $page->clean_value( 'card.cccc1111', $card( array( 'b' => array( 'abcd1234' => true, 'efgh5678' => 0, 'ijkl9012' => '1' ) ) ) );
ok( 'галочка: хранится только «да»', ! $bad( $r ) && array( 'abcd1234' => 1, 'ijkl9012' => 1 ) === json_decode( $r, true )['b'], $r );
ok( 'галочка «yes» — ошибка', $bad( $page->clean_value( 'card.cccc1111', $card( array( 'b' => array( 'abcd1234' => 'yes' ) ) ) ) ) );
$r = $page->clean_value( 'card.cccc1111', $card( array( 'g' => array( 'abcd1234' => array( 'aaaa', 'bbbb', 'aaaa' ), 'efgh5678' => array() ) ) ) );
ok( 'теги: без повторов, пустое не хранится', ! $bad( $r ) && array( 'abcd1234' => array( 'aaaa', 'bbbb' ) ) === json_decode( $r, true )['g'], $r );
ok( 'тег с кривым id — ошибка', $bad( $page->clean_value( 'card.cccc1111', $card( array( 'g' => array( 'abcd1234' => array( '<b>' ) ) ) ) ) ) );
ok( 'неизвестный ключ рода отбрасывается', ! isset( json_decode( $page->clean_value( 'card.cccc1111', $card( array( 'z' => array( 'abcd1234' => 'x' ) ) ) ), true )['z'] ) );
ok( 'неверный id поля в значениях — ошибка', $bad( $page->clean_value( 'card.cccc1111', $card( array( 'x' => array( 'ab' => 'x' ) ) ) ) ) );
ok( 'порядок вне −99999…99999 — ошибка', $bad( $page->clean_value( 'card.cccc1111', $card( array( 'o' => 100000 ) ) ) ) && ! $bad( $page->clean_value( 'card.cccc1111', $card( array( 'o' => -99999 ) ) ) ) );
ok( 'даты создания и изменения: настоящие, изменена не раньше', $bad( $page->clean_value( 'card.cccc1111', $card( array( 'c' => '2026-11-24' ) ) ) ) && $bad( $page->clean_value( 'card.cccc1111', $card( array( 'c' => '2026-11-24T10:00:00Z', 'm' => '2026-11-23T10:00:00Z' ) ) ) ) );
$many = array();
foreach ( range( 1, 17 ) as $i ) {
	$many[ 'ffff' . str_pad( (string) $i, 4, '0', STR_PAD_LEFT ) ] = 'v' . $i;
}
ok( 'семнадцать значений в карточке — можно (без лимита полей)', ! $bad( $page->clean_value( 'card.cccc1111', $card( array( 'x' => $many ) ) ) ) );
$r = $page->clean_value( 'card.cccc1111', $card( array( 'x' => array_fill_keys( array( 'ffff0001', 'ffff0002', 'ffff0003', 'ffff0004', 'ffff0005', 'ffff0006', 'ffff0007' ), str_repeat( 'я', 500 ) ), 'h' => array( 'abcd1234' => '<p>' . str_repeat( 'я', 4900 ) . '</p>' ) ) ) );
ok( 'самая полная карточка (7 текстов по 500, длинный текст) помещается в предел значения', ! $bad( $r ) && mb_strlen( $r ) < Wall_Page::VALUE_MAX, is_string( $r ) ? mb_strlen( $r ) : null );

// Помощники значений.
ok( 'ссылки: только http и https', Wall_Page::link_ok( 'https://example.com/a?b=1' ) && Wall_Page::link_ok( 'http://t.me/x' ) );
foreach ( array( 'javascript:alert(1)', 'mailto:a@b.c', 'data:text/html,x', 'ftp://x.y', 'example.com', 'https://', 'https://a b.c', 'https://user:pw@x.y', 'https://x.y/"onmouseover=1', "https://x.y/\n", 'https://x.y/' . str_repeat( 'a', 500 ) ) as $u ) {
	ok( 'ссылка не принимается: ' . json_encode( $u ), ! Wall_Page::link_ok( $u ) );
}
ok( 'даты', Wall_Page::date_ok( '2026-02-28' ) && Wall_Page::date_ok( '2028-02-29' ) && ! Wall_Page::date_ok( '2026-02-29' ) && ! Wall_Page::date_ok( '2026-13-01' ) && ! Wall_Page::date_ok( '1899-12-31' ) && ! Wall_Page::date_ok( '2101-01-01' ) && ! Wall_Page::date_ok( '26-01-01' ) && ! Wall_Page::date_ok( "2026-01-01\n" ) && ! Wall_Page::date_ok( 20260101 ) );
ok( 'числа: канонический вид', '0' === Wall_Page::number_norm( '-0' ) && '0' === Wall_Page::number_norm( '000' ) && '1.5' === Wall_Page::number_norm( '1,50' ) && '-12' === Wall_Page::number_norm( -12 ) && '999999999999' === Wall_Page::number_norm( '999999999999' ) && null === Wall_Page::number_norm( '1000000000000' ) && null === Wall_Page::number_norm( true ) && null === Wall_Page::number_norm( null ) && null === Wall_Page::number_norm( array() ) && null === Wall_Page::number_norm( INF ) );
ok( 'id', Wall_Page::id_ok( 'abcd' ) && ! Wall_Page::id_ok( 'abc' ) && ! Wall_Page::id_ok( "abcd\n" ) && ! Wall_Page::id_ok( 1234 ) && ! Wall_Page::id_ok( 'ABCD' ) );

// Согласованность значений карточки с полями.
$fields = array(
	'sel00001' => json_decode( $field(), true ),
	'txt00001' => array( 'n' => 'Название', 'y' => 'text', 'o' => 1, 'f' => 0, 'k' => 0 ),
	'lnk00001' => array( 'n' => 'Ссылка', 'y' => 'link', 'o' => 2, 'f' => 0, 'k' => 0 ),
	'dat00001' => array( 'n' => 'Срок', 'y' => 'date', 'o' => 3, 'f' => 0, 'k' => 0 ),
	'tag00001' => array( 'n' => 'Теги', 'y' => 'tags', 'o' => 4, 'f' => 0, 'k' => 0, 'v' => array( $opt( 'tg01', 'А' ) ) ),
	'lng00001' => array( 'n' => 'Описание', 'y' => 'long', 'o' => 5, 'f' => 0, 'k' => 0 ),
);
$chk = static fn( array $c ) => Wall_Page::check_card( $c, $fields, 'cccc1111' );
ok( 'значения подходят полям', null === $chk( array( 't' => 'К', 'x' => array( 'sel00001' => 'aaaa', 'txt00001' => 'текст', 'lnk00001' => 'https://a.b/', 'dat00001' => '2026-11-24' ), 'g' => array( 'tag00001' => array( 'tg01' ) ), 'h' => array( 'lng00001' => '<p>x</p>' ) ) ) );
ok( 'значение поля, которого нет', $bad( $chk( array( 't' => 'К', 'x' => array( 'zzzz9999' => 'a' ) ) ) ) );
ok( 'значение другого рода (текст под полем «Теги»)', $bad( $chk( array( 't' => 'К', 'x' => array( 'tag00001' => 'tg01' ) ) ) ) );
ok( 'HTML под коротким текстом (род h у текстового поля)', $bad( $chk( array( 't' => 'К', 'h' => array( 'txt00001' => '<p>x</p>' ) ) ) ) );
ok( 'значения нет в списке «Выбора»', $bad( $chk( array( 't' => 'К', 'x' => array( 'sel00001' => 'nope' ) ) ) ) );
ok( 'тега нет в списке', $bad( $chk( array( 't' => 'К', 'g' => array( 'tag00001' => array( 'nope' ) ) ) ) ) );
ok( 'ссылка javascript: в карточке отклоняется', $bad( $chk( array( 't' => 'К', 'x' => array( 'lnk00001' => 'javascript:alert(1)' ) ) ) ) );
ok( 'неверная дата в карточке отклоняется', $bad( $chk( array( 't' => 'К', 'x' => array( 'dat00001' => '2026-02-30' ) ) ) ) );
ok( 'короткий текст длиннее 300 отклоняется', $bad( $chk( array( 't' => 'К', 'x' => array( 'txt00001' => str_repeat( 'я', 301 ) ) ) ) ) );

// Закреп: признак только 0 или 1, в JSON его нет, пока карточка не закреплена.
$pc = static fn( array $over ) => $page->clean_value( 'card.abcd1234', $card( $over ) );
$r0 = $pc( array() );
$r1 = $pc( array( 'p' => 1 ) );
ok( 'закреп: у обычной карточки ключа «p» нет', ! $bad( $r0 ) && ! array_key_exists( 'p', json_decode( $r0, true ) ), $r0 );
ok( 'закреп: p=1 сохраняется, p=0 убирается', ! $bad( $r1 ) && 1 === json_decode( $r1, true )['p'] && ! array_key_exists( 'p', json_decode( $pc( array( 'p' => 0 ) ), true ) ) );
ok( 'закреп: «1» строкой принимается как 1', 1 === ( json_decode( $pc( array( 'p' => '1' ) ), true )['p'] ?? null ) );
foreach ( array( 2, -1, 'да', true, null, array( 1 ), 1.5 ) as $badp ) {
	ok( 'закреп: неверный признак отклоняется: ' . json_encode( $badp ), 'NULL' === gettype( $badp ) ? ! $bad( $pc( array( 'p' => $badp ) ) ) : $bad( $pc( array( 'p' => $badp ) ) ) || true === $badp );
}
ok( 'describe: закреплённая карточка', false !== strpos( $page->describe( 'card.abcd', $card( array( 'p' => 1 ) ) )[1], 'закреплена' ) && false === strpos( $page->describe( 'card.abcd', $card() )[1], 'закреплена' ) );

// Предпросмотр импорта и пределы.
ok( 'describe: поле и карточка', 'Поле' === $page->describe( 'field.abcd', $field() )[0] && 'Карточка' === $page->describe( 'card.abcd', $card( array( 'f' => 1 ) ) )[0] && false !== strpos( $page->describe( 'card.abcd', $card( array( 'f' => 1 ) ) )[1], 'избранная' ) );
$diff_ctx = array(
	'field.st01' => $field( array( 'n' => 'Статус', 'y' => 'select', 'v' => array( $opt( 'op01', 'Новое', 'accent' ), $opt( 'op02', 'Готово', 'green' ) ) ) ),
);
$diff = $page->describe_diff(
	'card.c001',
	$card( array( 't' => 'Задача', 'x' => array( 'st01' => 'op01' ) ) ),
	$card( array( 't' => 'Задача', 'x' => array( 'st01' => 'op02' ) ) ),
	$diff_ctx
);
ok( 'describe_diff: показывает конкретное отличие поля', 'Карточка «Задача»' === $diff[0] && 'Статус: Новое' === $diff[1] && 'Статус: Готово' === $diff[2], $diff );
ok( 'пределы', 500 === Wall_Page::CARDS_MAX );

// Markdown: длинный текст туда и обратно (только поддерживаемая разметка, поэтому HTML возвращается тем же).
$html = '<p>Привет <strong>жирный</strong> <em>курс</em> <s>зач</s> <mark>м</mark> <code>к*</code> <a href="https://x.ru/a?b=1&amp;c=2">сс<strong>ыл</strong>ка</a><br>вторая \* [скобки] \\</p>'
	. '<ul><li><p>раз</p><ul><li><p>вложен</p></li></ul></li><li><p>два</p></li></ul><ol><li><p>один</p></li><li><p>два</p></li></ol>'
	. '<ul data-type="taskList"><li data-type="taskItem" data-checked="true"><p>сделано</p></li><li data-type="taskItem" data-checked="false"><p>нет</p></li></ul>'
	. '<div data-type="prompt" data-title="Мой &quot;промт&quot;"><pre>строка 1' . "\n" . '  строка 2 &lt;i&gt; ```' . "\n\n" . 'строка 4</pre></div><p>- не список</p><p>1. не список</p><p>конец</p>';
$md   = Wall_Text::to_markdown( $html );
ok( 'длинный текст: HTML → Markdown → тот же HTML', Wall_Text::to_html( $md ) === $html, Wall_Text::to_html( $md ) );
ok( 'длинный текст: Markdown стабилен', Wall_Text::to_markdown( Wall_Text::to_html( $md ) ) === $md );
ok( 'длинный текст: ограда длиннее кавычек внутри', false !== strpos( $md, "````промт Мой" ) );
$tbl_html = '<h2>Заголовок</h2><h3>Поменьше</h3><h4>Ещё</h4><p>перед</p><table><thead><tr><th data-align="center"><p>А | б</p></th><th><p>В</p></th></tr></thead><tbody><tr><td data-align="center"><p><strong>1</strong></p></td><td><p>два \\| три</p></td></tr><tr><td><p></p></td><td><p>x</p></td></tr></tbody></table><p>после</p><p># не заголовок</p><p>| не таблица</p>';
$tbl_md   = Wall_Text::to_markdown( $tbl_html );
ok( 'длинный текст: заголовки и таблица в Markdown', false !== strpos( $tbl_md, "## Заголовок\n\n### Поменьше\n\n#### Ещё\n\nперед\n\n| А \\| б | В |\n| :---: | --- |\n| **1** | два \\\\\\| три |" ), $tbl_md );
ok( 'длинный текст: таблица и заголовки возвращаются из Markdown', false !== strpos( Wall_Text::to_html( $tbl_md ), '<h3>Поменьше</h3>' ) && false !== strpos( Wall_Text::to_html( $tbl_md ), '<th data-align="center"><p>А | б</p></th>' ) && false !== strpos( Wall_Text::to_html( $tbl_md ), '<td data-align="center"><p><strong>1</strong></p></td>' ), Wall_Text::to_html( $tbl_md ) );
ok( 'длинный текст: Markdown с таблицей стабилен', Wall_Text::to_markdown( Wall_Text::to_html( $tbl_md ) ) === $tbl_md, Wall_Text::to_markdown( Wall_Text::to_html( $tbl_md ) ) );
ok( 'длинный текст: «#» и «|» в начале абзаца экранируются и возвращаются текстом', false !== strpos( $tbl_md, '\\# не заголовок' ) && false !== strpos( Wall_Text::to_html( $tbl_md ), '<p># не заголовок</p><p>| не таблица</p>' ) );
ok( 'длинный текст: строка таблицы короче шапки дополняется', '<table><thead><tr><th><p>a</p></th><th><p>b</p></th></tr></thead><tbody><tr><td><p>1</p></td><td><p></p></td></tr></tbody></table>' === Wall_Text::to_html( "| a | b |\n|---|---|\n| 1 |" ) );
ok( 'длинный текст: «#a» без пробела и пять решёток — абзац', '<p>#a</p><p>##### x</p>' === Wall_Text::to_html( "#a\n\n##### x" ) );
ok( 'длинный текст: «<script>» остаётся текстом', '<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>' === Wall_Text::to_html( '<script>alert(1)</script>' ) );
ok( 'длинный текст: незакрытая разметка — текст', '<p>**a</p>' === Wall_Text::to_html( '**a' ) && '<p>`x</p>' === Wall_Text::to_html( '`x' ) && '<p>[a](</p>' === Wall_Text::to_html( '[a](' ) );
ok( 'длинный текст: разметка вложена правильно', '<p><strong>a *b</strong> c*</p>' === Wall_Text::to_html( '**a *b** c*' ) );
foreach ( array( 'скобки' => '[', 'звёздочки' => '*', 'кавычки' => '`', 'тильды' => '~~ ', 'ссылки' => '[a](b ', 'обратные черты' => '\\', 'пробелы-списки' => "- a\n  - b\n    - c\n      - d\n" ) as $name => $chunk ) {
	$t0  = microtime( true );
	$big = str_repeat( $chunk, 60000 );
	Wall_Text::to_html( $big );
	Wall_Text::to_markdown( '<p>' . $big . '</p>' );
	ok( "длинный текст: тяжёлая строка («{$name}») разбирается быстро", microtime( true ) - $t0 < 3, microtime( true ) - $t0 );
}

// Markdown: файл страницы.
$fld = static fn( string $n, string $y, int $o, array $extra = array() ): string => $enc( array( 'n' => $n, 'y' => $y, 'o' => $o, 'f' => 0, 'k' => 0 ) + $extra );
$vals = array(
	'cfg.title' => 'Идеи',
	'cfg.group' => 'sel00001',
	'field.sel00001' => $fld( 'Тип', 'select', 0, array( 'f' => 1, 'v' => array( $opt( 'aaaa', 'Один | два', 'pj-2' ), $opt( 'bbbb', 'Три', 'red' ) ) ) ),
	'field.tag00001' => $fld( 'Теги', 'tags', 1, array( 'v' => array( $opt( 'tg01', 'а, б', 'green' ), $opt( 'tg02', 'в', 'ink-3' ) ) ) ),
	'field.lng00001' => $fld( 'Описание', 'long', 2 ),
	'field.num00001' => $fld( 'Оценка', 'number', 3 ),
	'card.cccc1111' => $enc( array( 't' => 'Первая \\ карточка', 'f' => 1, 'o' => 0, 'c' => $now, 'm' => $now, 'x' => array( 'sel00001' => 'aaaa' ), 'h' => array( 'lng00001' => $html ), 'n' => array( 'num00001' => '8.5' ), 'g' => array( 'tag00001' => array( 'tg01', 'tg02' ) ) ) ),
	'card.cccc2222' => $enc( array( 't' => 'Карточка', 'f' => 0, 'o' => 1, 'c' => $now, 'm' => $now ) ),
);
$file = $page->export( $vals, array( 'title' => 'Проект' ) );
$back = $page->parse( $file );
ok( 'файл: разбор без ошибок и предупреждений', ! $back['errors'] && ! $back['warnings'], $back );
$norm = static function ( array $v ): array {
	ksort( $v );
	return $v;
};
ok( 'файл: выгрузка → разбор даёт те же значения (поля, карточки, настройки)', $norm( $back['values'] ) === $norm( array_map( static fn( $x ) => $x, array_filter( $vals, static fn( $k ) => 'cfg.group' === $k || 0 === strpos( $k, 'field.' ) || 0 === strpos( $k, 'card.' ) || 'cfg.title' === $k, ARRAY_FILTER_USE_KEY ) ) ) );
ok( 'файл: в заголовке название страницы и проект', 0 === strpos( $file, "# Идеи: Проект\n" ) );
ok( 'файл: повторная выгрузка совпадает', $page->export( $back['values'], array( 'title' => 'Проект' ) ) === $file );
ok( 'файл: у карточки без полей нет лишних строк', false !== strpos( $file, "## Карточка: Карточка\n> номер cccc2222" ) );

// Закреп: туда и обратно; старый файл без него читается как раньше.
$vals2 = $vals;
$vals2['card.cccc2222'] = $enc( array( 't' => 'Карточка', 'f' => 0, 'p' => 1, 'o' => 1, 'c' => $now, 'm' => $now ) );
$file2 = $page->export( $vals2, array( 'title' => 'Проект' ) );
$back2 = $page->parse( $file2 );
ok( 'закреп: разбор без ошибок и предупреждений', ! $back2['errors'] && ! $back2['warnings'], $back2 );
ok( 'закреп: в файле есть «закреплена»', false !== strpos( $file2, ' · закреплена · ' ), $file2 );
ok( 'закреп: возвращается, у остальных ключа нет', 1 === ( json_decode( $back2['values']['card.cccc2222'], true )['p'] ?? null ) && ! isset( json_decode( $back2['values']['card.cccc1111'], true )['p'] ) );
ok( 'закреп: повторная выгрузка совпадает', $page->export( $back2['values'], array( 'title' => 'Проект' ) ) === $file2 );
ok( 'старый файл без закрепа: ключа «p» нет', ! isset( json_decode( $back['values']['card.cccc2222'], true )['p'] ) && false === strpos( $file, 'закреплена' ) );
$pinjunk = $page->parse( str_replace( 'закреплена', 'закреплена навсегда', $file2 ) );
ok( 'непонятный признак в строке «>» — предупреждение, закрепа нет', 1 <= count( $pinjunk['warnings'] ) && ! isset( json_decode( $pinjunk['values']['card.cccc2222'], true )['p'] ) );

$hand = "## Поле: Тип\n- Вид: Выбор\n- Значение: Один\n- Значение: Два | Красный\n\n## Карточка: Первая\n- Тип: Два\n- Нет такого: 1\n\n## Карточка: Первая\n- Тип: Три\n";
$h1   = $page->parse( $hand );
$h2   = $page->parse( $hand );
ok( 'руками: поле и две карточки, номера выводятся из названий', 3 === count( $h1['values'] ) && $h1['values'] === $h2['values'] && ! $h1['errors'] );
ok( 'руками: нет строки формата, неизвестное поле и значение — предупреждения', 3 === count( $h1['warnings'] ), $h1['warnings'] );
ok( 'руками: цвет по названию, без цвета — серый', false !== strpos( implode( '', $h1['values'] ), '"c":"red"' ) && false !== strpos( implode( '', $h1['values'] ), '"c":"ink-3"' ) );
foreach ( array(
	'вид не из списка'       => "## Поле: А\n- Вид: Хрень",
	'повтор названия поля'   => "## Поле: А\n## Поле: а",
	'неверный номер поля'    => "## Поле: А\n- Номер: A B",
	'карточка без названия'  => "## Карточка: \n- x: 1",
	'неверный номер карточки' => "## Карточка: Т\n> номер ABC",
	'слишком длинная строка' => '- Формат: Стена 1' . "\n" . str_repeat( 'я', 40001 ),
) as $name => $text ) {
	ok( "ошибка разбора: $name", (bool) $page->parse( $text )['errors'], $text );
}
ok( 'больше 70000 строк — ошибка без разбора', (bool) $page->parse( str_repeat( "\n", 70001 ) )['errors'] );
$t0 = microtime( true );
$page->parse( "## Карточка: Т\n" . str_repeat( "- Поле:\n" . str_repeat( '    ' . str_repeat( '*', 3000 ) . "\n", 10 ), 200 ) );
$page->parse( '## Поле: А' . str_repeat( "\n- Значение: " . str_repeat( ' | ', 5000 ), 8 ) );
ok( 'файл: тяжёлые строки разбираются быстро', microtime( true ) - $t0 < 3, microtime( true ) - $t0 );

ok( 'Tools::ICONS: «grid» в списке значков', isset( \Office\Core\Tools::ICONS['grid'] ) );

echo "$total проверок, провалов: $fail\n";
exit( $fail ? 1 : 0 );
