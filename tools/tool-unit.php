<?php
// Проверка ключей и ссылок страниц-инструментов без WordPress: php tools/tool-unit.php
define( 'ABSPATH', __DIR__ );
define( 'OFFICE_DEV_TOOLS', 'false' );
require __DIR__ . '/../plugin/office-core/includes/class-tool-page.php';
require __DIR__ . '/../plugin/office-core/includes/class-tools.php';
require __DIR__ . '/../plugin/office-core/includes/tool-pages/class-dev-sample.php';

use Office\Core\Tool_Page;
use Office\Core\Tool_Pages\Dev_Sample;
use Office\Core\Tools;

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

$sample  = new Dev_Sample();
$default = new class() extends Tool_Page {
	public function key(): string {
		return 'any-page';
	}
	public function title(): string {
		return 'Любая';
	}
};
$key_ok  = new ReflectionMethod( Tools::class, 'key_ok' );

// Ключ с переводом строки в конце: `$` без D пропускал его, теперь отклоняется везде.
foreach ( array( "row.a.done\n", "row.a.title\n", "row.a.note\n", "row.a.link\n", "row.a.done\r\n", "\nrow.a.done" ) as $bad ) {
	ok( 'Dev_Sample::valid_key отклоняет ' . json_encode( $bad ), false === $sample->valid_key( $bad ) );
	ok( 'Tools::key_ok отклоняет ' . json_encode( $bad ), false === $key_ok->invoke( null, $sample, $bad ) );
	ok( 'Tool_Page::valid_key по умолчанию отклоняет ' . json_encode( $bad ), false === $default->valid_key( $bad ) );
	ok( 'общее правило ключа отклоняет ' . json_encode( $bad ), false === $key_ok->invoke( null, $default, $bad ) );
}
foreach ( array( 'row.a.done', 'row.a-1.title', 'row.abc.note', 'row.abc.link' ) as $good ) {
	ok( 'Dev_Sample принимает ' . $good, true === $sample->valid_key( $good ) && true === $key_ok->invoke( null, $sample, $good ) );
}
ok( 'ключ страницы в реестре: «dev-sample\n» не подходит', 0 === preg_match( '/^[a-z][a-z0-9-]{1,39}$/D', "dev-sample\n" ) );

// Страницы разработки включаются только строгим true.
ok( "OFFICE_DEV_TOOLS = 'false' (строка) не включает страницы", false === Tools::dev() );

// Ссылки: только https, http и mailto.
foreach ( array( 'https://example.com', 'http://example.com/a?b=1#c', 'HTTPS://t.me/name', 'https://[::1]:8080/x', 'mailto:a@example.com' ) as $good ) {
	ok( 'ссылка проходит: ' . $good, $good === Tools::safe_url( $good ) );
}
$bad_urls = array(
	'javascript:alert(1)',
	'JaVaScRiPt:alert(1)',
	' javascript:alert(1)',
	"java\tscript:alert(1)",
	"java\nscript:alert(1)",
	'data:text/html,<script>x</script>',
	'vbscript:x',
	'tg://resolve?domain=x',
	'file:///etc/passwd',
	'//example.com',
	'/relative',
	'example.com',
	'https:///x',
	'https://user:pw@example.com',
	'https://a@evil.com',
	'https://example.com/ x',
	"https://example.com/\n",
	'https://example.com/"onmouseover="x',
	'https://example.com/<b>',
	"https://example.com/\u{202E}x",
	"https://example.com/\u{200B}x",
	'https://example.com/\\evil',
	'<img src=x onerror=alert(1)>',
	'',
	'https://example.com/' . str_repeat( 'a', 2000 ),
	"https://example.com/\xFF",
);
foreach ( $bad_urls as $bad ) {
	ok( 'ссылка отклонена: ' . json_encode( $bad, JSON_INVALID_UTF8_SUBSTITUTE ), null === Tools::safe_url( $bad ) );
}

echo $fail ? "Провалено: $fail из $total\n" : "Все $total проверок прошли\n";
exit( $fail ? 1 : 0 );
