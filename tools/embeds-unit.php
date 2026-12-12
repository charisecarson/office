<?php
/**
 * Юнит-проверка Sanitizer (Google embeds), Google_Page, Html_Page и Sandbox.
 */

define( 'ABSPATH', __DIR__ . '/' );

if ( ! function_exists( 'wp_check_invalid_utf8' ) ) {
	function wp_check_invalid_utf8( $text ) {
		return (string) $text;
	}
}
if ( ! function_exists( 'esc_attr' ) ) {
	function esc_attr( $text ) {
		return htmlspecialchars( (string) $text, ENT_QUOTES, 'UTF-8' );
	}
}
if ( ! function_exists( 'esc_html' ) ) {
	function esc_html( $text ) {
		return htmlspecialchars( (string) $text, ENT_QUOTES, 'UTF-8' );
	}
}
if ( ! function_exists( 'wp_strip_all_tags' ) ) {
	function wp_strip_all_tags( $text ) {
		return strip_tags( (string) $text );
	}
}
if ( ! function_exists( 'wp_json_encode' ) ) {
	function wp_json_encode( $data, $flags = 0 ) {
		return json_encode( $data, $flags );
	}
}
if ( ! function_exists( 'wp_kses' ) ) {
	function wp_kses( $html, $allowed ) {
		$tags = '<' . implode( '><', array_keys( $allowed ) ) . '>';
		return strip_tags( $html, $tags );
	}
}
if ( ! class_exists( 'WP_Error' ) ) {
	class WP_Error {
		public string $code;
		public string $message;
		public function __construct( $code = '', $message = '' ) {
			$this->code    = (string) $code;
			$this->message = (string) $message;
		}
		public function get_error_message(): string {
			return $this->message;
		}
	}
}
if ( ! function_exists( 'is_wp_error' ) ) {
	function is_wp_error( $thing ): bool {
		return $thing instanceof WP_Error;
	}
}

require_once __DIR__ . '/../plugin/office-core/includes/class-text.php';
require_once __DIR__ . '/../plugin/office-core/includes/class-db.php';
require_once __DIR__ . '/../plugin/office-core/includes/class-sanitizer.php';
require_once __DIR__ . '/../plugin/office-core/includes/class-tool-page.php';
require_once __DIR__ . '/../plugin/office-core/includes/class-tools.php';
require_once __DIR__ . '/../plugin/office-core/includes/tool-pages/class-google-page.php';
require_once __DIR__ . '/../plugin/office-core/includes/tool-pages/class-html-page.php';
require_once __DIR__ . '/../plugin/office-core/includes/class-sandbox.php';

use Office\Core\Sanitizer;
use Office\Core\Sandbox;
use Office\Core\Tool_Pages\Google_Page;
use Office\Core\Tool_Pages\Html_Page;

function ok( bool $cond, string $msg ): void {
	if ( ! $cond ) {
		fwrite( STDERR, "FAIL: $msg\n" );
		exit( 1 );
	}
}

// 1. Sanitizer::parse_google_url
$doc = Sanitizer::parse_google_url( 'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit?usp=sharing' );
ok( is_array( $doc ) && 'document' === $doc['kind'], 'Valid Google Doc parsed' );
ok( 'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/preview' === $doc['embed_preview'], 'Doc preview URL' );

$sheet = Sanitizer::parse_google_url( 'https://docs.google.com/spreadsheets/u/1/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit#gid=42' );
ok( is_array( $sheet ) && 'spreadsheets' === $sheet['kind'] && str_ends_with( $sheet['embed_preview'], '#gid=42' ), 'Sheet gid preserved' );

ok( null === Sanitizer::parse_google_url( 'https://evil.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit' ), 'Non-Google domain rejected' );
ok( null === Sanitizer::parse_google_url( 'javascript:alert(1)' ), 'javascript: rejected' );

// 2. Sanitizer::clean + is_blank + render (no raw iframe in DB)
$raw   = '<iframe src="https://evil.com"></iframe><div data-type="gdoc" data-url="https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit" data-title="Бюджет"></div>';
$clean = Sanitizer::clean( $raw );
ok( false === stripos( $clean, '<iframe' ), 'Raw iframe stripped' );
ok( str_contains( $clean, 'data-type="gdoc"' ) && str_contains( $clean, 'data-kind="spreadsheets"' ), 'Clean gdoc preserved' );
ok( ! Sanitizer::is_blank( $clean ), 'Note with only gdoc is not blank' );

$rendered = Sanitizer::render( $clean );
ok( str_contains( $rendered, 'class="gembed"' ) && str_contains( $rendered, 'Открыть в Google' ), 'Rendered gembed markup' );
ok( false === stripos( $rendered, '<iframe' ), 'Server render emits placeholder without iframe' );

// 3. Google_Page validation
$gp = new Google_Page( 'google-abc123' );
ok( 'google-abc123' === $gp->key(), 'Google_Page dynamic key' );
ok( is_wp_error( $gp->clean_value( 'cfg.url', 'https://example.com/doc' ) ), 'Google_Page rejects non-Google URL' );
ok( 'preview' === $gp->clean_value( 'cfg.mode', 'invalid' ), 'Google_Page defaults mode to preview' );
ok( 'edit' === $gp->clean_value( 'cfg.mode', 'edit' ), 'Google_Page allows edit mode' );

// 4. Html_Page validation & 3MB limit
$hp = new Html_Page( 'html-xyz987' );
ok( 4500000 === $hp->page_chars(), 'Html_Page page_chars allows 3MB HTML + 1MB state' );
ok( ! is_wp_error( $hp->clean_value( 'page.html', str_repeat( 'a', 2000000 ) ) ), 'Html_Page accepts 2MB HTML' );
ok( is_wp_error( $hp->clean_value( 'page.html', str_repeat( 'a', 3200000 ) ) ), 'Html_Page rejects >3MB HTML' );
ok( ! is_wp_error( $hp->clean_value( 'page.state', '{"count":1}' ) ), 'Html_Page accepts valid JSON state' );
ok( is_wp_error( $hp->clean_value( 'page.state', '{bad json' ) ), 'Html_Page rejects invalid JSON state' );

// 5. Sandbox CSP & bridge injection
$csp = Sandbox::csp_header();
ok( str_contains( $csp, 'sandbox allow-scripts allow-forms allow-modals allow-downloads' ), 'Sandbox CSP has sandbox directive' );
ok( ! str_contains( $csp, 'allow-same-origin' ), 'Sandbox CSP strictly omits allow-same-origin' );
ok( str_contains( $csp, 'https://fonts.googleapis.com' ) && str_contains( $csp, 'https://fonts.gstatic.com' ), 'Sandbox CSP allows Google Fonts' );

$injected = Sandbox::inject_bridge( '<!doctype html><html><head><title>T</title></head><body>Hi</body></html>', true, 'tok123' );
ok( str_contains( $injected, 'window.officeState=' ) && str_contains( $injected, 'tok123' ), 'Bridge injected into head' );

echo "OK\n";
