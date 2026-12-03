<?php
/**
 * Левая рельса: значки разделов, подписи во всплывающей подсказке (на телефоне рельса выезжает с подписями).
 *
 * @package Office\App
 *
 * @var array<string,mixed> $args Экран.
 */

defined( 'ABSPATH' ) || exit;

$office_current = (string) $args['rail'];
$office_manage  = office_can_manage();
$office_theme   = office_app_theme();
$office_next    = 'light' === $office_theme ? 'dark' : ( 'dark' === $office_theme ? 'cold' : 'dark' );
$office_labels  = array(
	'light' => 'Светлая тема',
	'dark'  => 'Тёмная тема',
	'cold'  => 'Холодная тема',
);
$office_item    = static function ( string $key, string $label, string $icon, string $path ) use ( $office_current ): void {
	printf(
		'<a class="rail__item" href="%s" aria-label="%s"%s>%s<span class="rail__t">%s</span></a>',
		esc_url( home_url( $path ) ),
		esc_attr( $label ),
		$key === $office_current ? ' aria-current="page"' : '',
		office_icon( $icon ), // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		esc_html( $label )
	);
};
?>
<nav class="rail" id="rail" aria-label="Разделы">
	<?php $office_item( 'home', 'Главная', 'home', '/' ); ?>
	<a class="rail__item rail__item--projects" href="<?php echo esc_url( home_url( $office_manage ? '/projects/' : '/' ) ); ?>" aria-label="Проекты" aria-haspopup="true" aria-expanded="false" aria-controls="nav-panel" data-nav-toggle<?php echo 'projects' === $office_current ? ' aria-current="page"' : ''; ?>><?php echo office_icon( 'projects' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?><span class="rail__t">Проекты</span></a>
	<?php
	if ( $office_manage ) {
		$office_item( 'calendar', 'Календарь', 'calendar', '/calendar/' );
		$office_item( 'reference', 'Справочник', 'reference', '/reference/' );
		echo '<span class="rail__sep"></span>';
		printf(
			'<button class="rail__item" type="button" aria-label="Фокус-таймер" data-focus-free>%s<span class="rail__t">Фокус-таймер</span></button>',
			office_icon( 'timer' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		);
	} else {
		echo '<span class="rail__sep"></span>';
	}
	$office_item( 'search', 'Поиск', 'search', '/search/' );
	if ( $office_manage ) {
		$office_item( 'archive', 'Архив', 'archive', '/archive/' );
	}
	?>
	<span class="rail__gap"></span>
	<button class="rail__item rail__item--theme" type="button" aria-label="<?php echo esc_attr( $office_labels[ $office_next ] ); ?>" data-next="<?php echo esc_attr( $office_next ); ?>" data-theme-toggle><?php echo office_icon( 'sun', 'icon--sun' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?><?php echo office_icon( 'moon', 'icon--moon' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?><?php echo office_icon( 'snow', 'icon--snow' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?><span class="rail__t"><?php echo esc_html( $office_labels[ $office_next ] ); ?></span></button>
	<?php if ( $office_manage ) : ?>
		<?php $office_item( 'settings', 'Настройки', 'settings', '/settings/' ); ?>
	<?php else : ?>
		<a class="rail__item" href="<?php echo esc_url( wp_logout_url( home_url( '/' ) ) ); ?>" aria-label="Выйти"><?php echo office_icon( 'user' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?><span class="rail__t">Выйти</span></a>
	<?php endif; ?>
</nav>
