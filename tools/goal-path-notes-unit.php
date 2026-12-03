<?php
// Заметки и теги страницы «Путь к цели» без WordPress: ключи, очистка, пределы, ссылки заметок на теги, предпросмотр. php tools/goal-path-notes-unit.php
// wp_kses здесь упрощённая подмена (настоящую очистку описания проверяет rest-goal-path-notes.mjs на стенде).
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

use Office\Core\Tool_Pages\Goal_Path;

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
$stamp = gmdate( 'Y-m-d\TH:i:s\Z' );

foreach ( array( 'note.abcd', 'tag.a1b2c3d4', 'cfg.seed', 'note.' . str_repeat( 'a', 16 ) ) as $k ) {
	ok( "ключ подходит: $k", $page->valid_key( $k ) );
}
foreach ( array( 'note', 'note.abc', 'note.ABCD', "note.abcd\n", 'tag.ab-cd', 'note.abcd.efgh', 'tag.' . str_repeat( 'a', 17 ), "cfg.seed\n" ) as $k ) {
	ok( 'ключ не подходит: ' . json_encode( $k ), ! $page->valid_key( $k ) );
}

// Отметка стартовых тегов.
ok( 'seed 1', '1' === $page->clean_value( 'cfg.seed', '1' ) );
ok( 'seed 0 — ошибка', is_wp_error( $page->clean_value( 'cfg.seed', '0' ) ) );
ok( 'seed пустой — ошибка', is_wp_error( $page->clean_value( 'cfg.seed', '' ) ) );

// Тег.
$tag = static fn( array $over = array() ): string => json_encode( array_merge( array(
	'n' => 'на потом',
	'c' => 2,
	'o' => 1,
), $over ), JSON_UNESCAPED_UNICODE );
$t   = $page->clean_value( 'tag.abcd', $tag() );
ok( 'тег принимается', is_string( $t ) && array(
	'n' => 'на потом',
	'c' => 2,
	'o' => 1,
) === json_decode( $t, true ), $t );
ok( 'повторная очистка тега не меняет', $t === $page->clean_value( 'tag.abcd', (string) $t ) );
ok( 'тег с разметкой хранится текстом', 'a b' === json_decode( (string) $page->clean_value( 'tag.abcd', $tag( array( 'n' => " a \n b " ) ) ), true )['n'] );
foreach ( array(
	'пустое имя'  => array( 'n' => '  ' ),
	'31 знак'     => array( 'n' => str_repeat( 'я', 31 ) ),
	'цвет 0'      => array( 'c' => 0 ),
	'цвет 7'      => array( 'c' => 7 ),
	'порядок < 0' => array( 'o' => -1 ),
	'имя не строка' => array( 'n' => array( 'x' ) ),
) as $name => $over ) {
	ok( "тег: $name — ошибка", is_wp_error( $page->clean_value( 'tag.abcd', $tag( $over ) ) ) );
}
ok( 'тег 30 знаков', ! is_wp_error( $page->clean_value( 'tag.abcd', $tag( array( 'n' => str_repeat( 'я', 30 ) ) ) ) ) );
ok( 'тег — не JSON', is_wp_error( $page->clean_value( 'tag.abcd', 'просто текст' ) ) );

// Заметка.
$note = static fn( array $over = array() ): string => json_encode( array_merge( array(
	't' => 'Идея',
	'h' => '<p>Текст <strong>важный</strong></p>',
	'f' => 0,
	'u' => 1,
	'g' => array( 'abcd' ),
	'c' => $stamp,
	'm' => $stamp,
), $over ), JSON_UNESCAPED_UNICODE );
$n    = $page->clean_value( 'note.n001', $note() );
ok( 'заметка принимается', is_string( $n ), $n );
$d = is_string( $n ) ? json_decode( $n, true ) : array();
ok( 'заметка в каноническом виде', array( 't', 'h', 'f', 'u', 'g', 'c', 'm', 'o' ) === array_keys( $d ) && 'Идея' === $d['t'] && 1 === $d['u'] && array( 'abcd' ) === $d['g'], $n );
ok( 'повторная очистка заметки не меняет', $n === $page->clean_value( 'note.n001', (string) $n ) );
ok( 'описание: <script> и <img onerror> уходят', ! str_contains( (string) $page->clean_value( 'note.n001', $note( array( 'h' => '<p>а</p><script>alert(1)</script><img src=x onerror=alert(1)>' ) ) ), 'onerror' ) );
$dirty = json_decode( (string) $page->clean_value( 'note.n001', $note( array( 'h' => '<p onclick="x()">а<iframe src="//e"></iframe></p>' ) ) ), true );
ok( 'описание: onclick и iframe уходят', '<p>а</p>' === $dirty['h'], $dirty );
$rich = $page->clean_value( 'step.s001.t001', '{"t":"Позвонить","o":1,"d":0,"h":"<p>Позвонить <b>маме</b></p><script>alert(1)</script>"}' );
ok( 'шаг с описанием: разметка очищена', is_string( $rich ) && false === strpos( $rich, 'script' ) && false !== strpos( $rich, 'h' ), $rich );
ok( 'шаг с пустым описанием хранится без поля h', false === strpos( (string) $page->clean_value( 'step.s001.t001', '{"t":"а","o":1,"d":0,"h":"<p></p>"}' ), '"h"' ) );
ok( 'описание шага длиннее предела — ошибка', is_wp_error( $page->clean_value( 'step.s001.t001', json_encode( array( 't' => 'а', 'o' => 1, 'd' => 0, 'h' => '<p>' . str_repeat( 'я', 2600 ) . '</p>' ), JSON_UNESCAPED_UNICODE ) ) ) );
ok( 'пустое описание хранится пустым', '' === json_decode( (string) $page->clean_value( 'note.n001', $note( array( 'h' => '<p></p>' ) ) ), true )['h'] );
ok( 'название обрезает пробелы', 'а б' === json_decode( (string) $page->clean_value( 'note.n001', $note( array( 't' => " а \n б " ) ) ), true )['t'] );
ok( 'теги без повторов', array( 'abcd', 'efgh' ) === json_decode( (string) $page->clean_value( 'note.n001', $note( array( 'g' => array( 'abcd', 'abcd', 'efgh' ) ) ) ), true )['g'] );
ok( 'описание 6000 знаков', ! is_wp_error( $page->clean_value( 'note.n001', $note( array( 'h' => '<p>' . str_repeat( 'я', 5990 ) . '</p>' ) ) ) ) );
foreach ( array(
	'без названия'            => array( 't' => '  ' ),
	'название 121 знак'       => array( 't' => str_repeat( 'я', 121 ) ),
	'описание не строка'      => array( 'h' => array( 'x' ) ),
	'описание больше предела' => array( 'h' => '<p>' . str_repeat( 'я', 6500 ) . '</p>' ),
	'избранное 2'             => array( 'f' => 2 ),
	'срочность 3'             => array( 'u' => 3 ),
	'срочность -1'            => array( 'u' => -1 ),
	'теги не список'          => array( 'g' => array( 'a' => 'abcd' ) ),
	'тег с заглавной'         => array( 'g' => array( 'ABCD' ) ),
	'тег короткий'            => array( 'g' => array( 'abc' ) ),
	'шесть тегов'             => array( 'g' => array( 'aaaa', 'bbbb', 'cccc', 'dddd', 'eeee', 'ffff' ) ),
	'нет даты создания'       => array( 'c' => '' ),
	'дата не момент'          => array( 'm' => '2026-11-23' ),
	'не настоящая дата'       => array( 'c' => '2026-02-30T10:00:00Z' ),
	'до 2020 года'            => array(
		'c' => '2019-12-31T10:00:00Z',
		'm' => '2019-12-31T10:00:00Z',
	),
	'в далёком будущем'       => array(
		'c' => '2090-01-01T00:00:00Z',
		'm' => '2090-01-01T00:00:00Z',
	),
	'порядок вне границ'      => array( 'o' => 100000 ),
	'порядок — не число'      => array( 'o' => 'x' ),
	'порядок дробный'         => array( 'o' => 1.5 ),
	'изменена раньше создания' => array(
		'c' => '2026-11-23T10:00:00Z',
		'm' => '2026-11-23T09:00:00Z',
	),
) as $name => $over ) {
	ok( "заметка: $name — ошибка", is_wp_error( $page->clean_value( 'note.n001', $note( $over ) ) ) );
}
ok( 'порядок хранится', -5 === json_decode( (string) $page->clean_value( 'note.n001', $note( array( 'o' => -5 ) ) ), true )['o'] );
ok( 'порядок по умолчанию 0', 0 === json_decode( (string) $page->clean_value( 'note.n001', $note() ), true )['o'] );
ok( 'заметка — не JSON', is_wp_error( $page->clean_value( 'note.n001', 'текст' ) ) );
ok( 'заметка — список', is_wp_error( $page->clean_value( 'note.n001', '["a"]' ) ) );

// Пределы и ссылки на теги.
$keys = static function ( string $prefix, int $n ): array {
	$out = array();
	for ( $i = 0; $i < $n; $i++ ) {
		$out[ $prefix . '.k' . str_pad( (string) $i, 4, '0', STR_PAD_LEFT ) ] = true;
	}
	return $out;
};
$noteOf = static fn( array $g ): string => (string) $GLOBALS['page']->clean_value( 'note.n001', $GLOBALS['note']( array( 'g' => $g ) ) );
$tags   = array( 'tag.abcd' => (string) $t );
ok( 'заметка с существующим тегом', null === $page->check_write( array( 'note.n001' => $noteOf( array( 'abcd' ) ) ), array( 'tag.abcd' ) ) );
ok( 'заметка и её новый тег в одном пакете', null === $page->check_write( array(
	'note.n001' => $noteOf( array( 'abcd' ) ),
	'tag.abcd'  => (string) $t,
), array() ) );
ok( 'заметка с неизвестным тегом — отказ', is_wp_error( $page->check_write( array( 'note.n001' => $noteOf( array( 'abcd' ) ) ), array() ) ) );
ok( 'заметка, ссылающаяся на тег, который удаляется в том же пакете — отказ', is_wp_error( $page->check_write( array(
	'note.n001' => $noteOf( array( 'abcd' ) ),
	'tag.abcd'  => null,
), array( 'tag.abcd' ) ) ) );
ok( 'снять тег с заметок и удалить его одним пакетом', null === $page->check_write( array(
	'note.n001' => $noteOf( array() ),
	'tag.abcd'  => null,
), array( 'tag.abcd', 'note.n001' ) ) );
ok( 'заметок 400', null === $page->check_write( array(), array_keys( $keys( 'note', 400 ) ) ) );
ok( 'заметок 401 — отказ', is_wp_error( $page->check_write( array( 'note.zzzz' => $noteOf( array() ) ), array_keys( $keys( 'note', 400 ) ) ) ) );
ok( 'тегов 20', null === $page->check_write( array(), array_keys( $keys( 'tag', 20 ) ) ) );
ok( 'тегов 21 — отказ', is_wp_error( $page->check_write( array( 'tag.zzzz' => (string) $t ), array_keys( $keys( 'tag', 20 ) ) ) ) );
ok( 'удаление заметки при полной странице', null === $page->check_write( array( 'note.k0000' => null ), array_keys( $keys( 'note', 400 ) ) ) );

// Предпросмотр.
ok( 'описание заметки', array( 'Заметка', 'Идея (важно)' ) === $page->describe( 'note.n001', (string) $n ), $page->describe( 'note.n001', (string) $n ) );
ok( 'описание избранной срочной', array( 'Заметка', 'Идея (срочно, избранная)' ) === $page->describe( 'note.n001', (string) $page->clean_value( 'note.n001', $note( array(
	'u' => 2,
	'f' => 1,
) ) ) ) );
ok( 'описание тега', array( 'Тег заметок', 'на потом' ) === $page->describe( 'tag.abcd', (string) $t ) );
ok( 'описание отметки', 'Стартовые теги заметок созданы' === $page->describe( 'cfg.seed', '1' )[0] );

// Выгрузка и разбор: описание с кавычками и переносом строки в одной строке.
$rich = (string) $page->clean_value( 'note.n002', $note( array( 'h' => '<p>«а» "б"</p><ul><li>раз</li></ul>' ) ) );
$out  = $page->export( array(
	'note.n002' => $rich,
	'tag.abcd'  => (string) $t,
), array(
	'id'    => 5,
	'title' => 'Проект',
) );
$back = $page->parse( $out );
ok( 'выгрузка и разбор возвращают те же значения', array(
	'note.n002' => $rich,
	'tag.abcd'  => (string) $t,
) === $back['values'], $back );

echo "Проверок: $total, провалов: $fail\n";
exit( $fail ? 1 : 0 );
