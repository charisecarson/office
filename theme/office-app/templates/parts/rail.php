<?php
/**
 * Колонка значков.
 *
 * @package Office\App
 *
 * @var array<string,mixed> $args Экран.
 */

defined( 'ABSPATH' ) || exit;

$office_current = (string) $args['rail'];
$office_item    = static function ( string $key, string $label, string $icon, string $path ) use ( $office_current ): void {
	printf(
		'<a class="rail__item" href="%s" aria-label="%s" data-tip="%s" data-tip-side="right"%s>%s</a>',
		esc_url( home_url( $path ) ),
		esc_attr( $label ),
		esc_attr( $label ),
		$key === $office_current ? ' aria-current="page"' : '',
		office_icon( $icon ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
};
?>
<nav class="rail" aria-label="Разделы">
	<a class="rail__logo" href="<?php echo esc_url( home_url( '/' ) ); ?>" aria-label="<?php echo esc_attr( get_bloginfo( 'name' ) ); ?>, на главную">
		<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.2" y="3.2" width="17.6" height="17.6" rx="6.4" fill="none" stroke="currentColor" stroke-width="2.4"/><circle cx="12" cy="12" r="2.7" fill="currentColor"/></svg>
	</a>
	<?php $office_item( 'home', 'Главная', 'home', '/' ); ?>
	<?php $office_manage = office_can_manage(); ?>
	<button class="rail__item rail__item--projects" type="button" aria-label="Проекты" aria-expanded="false" aria-controls="nav-panel" data-tip="Проекты" data-tip-side="right" data-nav-toggle<?php echo 'projects' === $office_current ? ' aria-current="true"' : ''; ?>><?php echo office_icon( 'projects' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
	<?php
	if ( $office_manage ) {
		$office_item( 'plan', 'План', 'plan', '/plan/' );
		$office_item( 'reference', 'Справочник', 'reference', '/reference/' );
		printf(
			'<button class="rail__item" type="button" aria-label="Фокус-таймер" data-tip="Фокус-таймер" data-tip-side="right" data-focus-free>%s</button>',
			office_icon( 'timer' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		);
	}
	$office_item( 'search', 'Поиск', 'search', '/search/' );
	?>
	<span class="rail__gap"></span>
	<?php if ( $office_manage ) : ?>
		<?php $office_item( 'archive', 'Архив', 'archive', '/archive/' ); ?>
		<span class="rail__spacer"></span>
		<button class="rail__item rail__item--theme" type="button" aria-label="Тёмная тема" aria-pressed="<?php echo 'dark' === office_app_theme() ? 'true' : 'false'; ?>" data-tip="Тема" data-tip-side="right" data-theme-toggle><?php echo office_icon( 'moon', 'icon--to-dark' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?><?php echo office_icon( 'sun', 'icon--to-light' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
		<?php $office_item( 'settings', 'Настройки', 'settings', '/settings/' ); ?>
	<?php else : ?>
		<span class="rail__spacer"></span>
		<button class="rail__item rail__item--theme" type="button" aria-label="Тёмная тема" aria-pressed="<?php echo 'dark' === office_app_theme() ? 'true' : 'false'; ?>" data-tip="Тема" data-tip-side="right" data-theme-toggle><?php echo office_icon( 'moon', 'icon--to-dark' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?><?php echo office_icon( 'sun', 'icon--to-light' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
		<a class="rail__item" href="<?php echo esc_url( wp_logout_url( home_url( '/' ) ) ); ?>" aria-label="Выйти" data-tip="Выйти" data-tip-side="right"><?php echo office_icon( 'user' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></a>
	<?php endif; ?>
</nav>
