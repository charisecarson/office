<?php
// Образцы «Пути к цели» и «Стены» (их строит src/js/import-guide.js, приходят в переменных окружения) проходят разбор и очистку так же, как предпросмотр импорта: без ошибок и предупреждений. php tools/import-guide-unit.php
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
require __DIR__ . '/../plugin/office-core/includes/tool-pages/class-goal-path.php';
require __DIR__ . '/../plugin/office-core/includes/tool-pages/class-wall-page.php';
require __DIR__ . '/../plugin/office-core/includes/tool-pages/class-wall-page-two.php';

use Office\Core\Tool_Pages\Goal_Path;
use Office\Core\Tool_Pages\Wall_Page;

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

/**
 * Предпросмотр без базы: разбор, ключи, очистка значений, целостность.
 */
function preview( $page, string $name, string $md ): array {
	ok( "$name: файл не пуст", '' !== trim( $md ) );
	$r = $page->parse( $md );
	ok( "$name: разбор без ошибок", array() === $r['errors'], $r['errors'] );
	ok( "$name: разбор без предупреждений", array() === $r['warnings'], $r['warnings'] );
	$writes = array();
	foreach ( $r['values'] as $key => $value ) {
		ok( "$name: ключ $key подходит", $page->valid_key( (string) $key ) );
		$clean = $page->clean_value( (string) $key, (string) $value );
		ok( "$name: значение $key принято", ! is_wp_error( $clean ), is_wp_error( $clean ) ? $clean->get_error_message() : null );
		$writes[ $key ] = is_wp_error( $clean ) ? $value : $clean;
	}
	ok( "$name: целостность и пределы", null === $page->check_write( $writes, array() ), is_wp_error( $page->check_write( $writes, array() ) ) ? $page->check_write( $writes, array() )->get_error_message() : null );
	return $r['values'];
}

$goal = preview( new Goal_Path(), 'путь к цели', (string) getenv( 'GUIDE_GOAL' ) );
$keys = array_keys( $goal );
foreach ( array( 'goal.', 'log.', 'stage.', 'step.', 'tag.', 'note.', 'cfg.title' ) as $p ) {
	ok( "путь к цели: есть $p", (bool) array_filter( $keys, static fn( $k ) => str_starts_with( (string) $k, $p ) ) );
}

$page = new Wall_Page();
foreach ( array(
	'стена по полям страницы' => 'GUIDE_WALL',
	'стена без полей'         => 'GUIDE_WALL_DEMO',
) as $name => $env ) {
	$vals  = preview( $page, $name, (string) getenv( $env ) );
	$cards = array_filter( array_keys( $vals ), static fn( $k ) => str_starts_with( (string) $k, 'card.' ) );
	$flds  = array_filter( array_keys( $vals ), static fn( $k ) => str_starts_with( (string) $k, 'field.' ) );
	ok( "$name: две карточки", 2 === count( $cards ) );
	ok( "$name: поля", count( $flds ) >= 2 );
}

// Цвета образца «Стены» те же, что на сервере.
$js = array( 'pj-1', 'pj-2', 'pj-3', 'pj-4', 'pj-5', 'pj-6', 'accent', 'amber', 'green', 'red', 'ink-3', 'rose', 'sky', 'olive' );
ok( 'цвета промпта совпадают с Wall_Page::COLORS', Wall_Page::COLORS === $js );


// Пределы, продублированные в промпте, совпадают с серверными.
$lim = json_decode( (string) getenv( 'GUIDE_LIMITS' ), true );
ok(
	'пределы «Стены» в промпте совпадают с Wall_Page',
	array(
		'fields'   => Wall_Page::FIELDS_MAX,
		'filters'  => Wall_Page::FILTERS_MAX,
		'options'  => Wall_Page::OPTIONS_MAX,
		'cards'    => Wall_Page::CARDS_MAX,
		'name'     => Wall_Page::NAME_MAX,
		'text'     => Wall_Page::TEXT_MAX,
		'title'    => Wall_Page::TITLE_MAX,
		'longText' => \Office\Core\Wall_Markdown::MAX_BLOCK,
	) === $lim['wall'],
	$lim['wall']
);
ok(
	'пределы «Пути к цели» в промпте совпадают с Goal_Path',
	array(
		'notes'    => Goal_Path::NOTES_MAX,
		'tags'     => Goal_Path::TAGS_MAX,
		'noteTags' => Goal_Path::NOTE_TAGS_MAX,
		'noteHtml' => Goal_Path::NOTE_HTML_MAX,
		'span'     => Goal_Path::SPAN_MAX,
	) === $lim['gp'],
	$lim['gp']
);

echo "Проверок: $total, провалов: $fail\n";
exit( $fail ? 1 : 0 );
