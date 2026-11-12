<?php
/**
 * Панель проектов по группам. Открывается из колонки значков, на телефоне — кнопкой меню.
 *
 * @package Office\App
 *
 * @var array<string,mixed> $args Экран.
 */

defined( 'ABSPATH' ) || exit;

$office_open_id = isset( $args['data']['project'] ) ? (int) $args['data']['project']['id'] : 0;
$office_groups  = office_grouped_projects();
?>
<aside class="nav-panel" id="nav-panel" aria-label="Проекты">
	<div class="nav-panel__title">
		Проекты
		<button class="icon-btn" type="button" aria-label="Скрыть список" title="Скрыть список" data-nav-close><?php echo office_icon( 'x' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
	</div>
	<?php if ( ! $office_groups ) : ?>
		<p class="nav-panel__empty">Проектов пока нет.</p>
	<?php endif; ?>
	<?php foreach ( $office_groups as $office_entry ) : ?>
		<div class="nav-group">
			<h2 class="nav-group__name"><?php echo esc_html( $office_entry['group']['name'] ); ?></h2>
			<?php foreach ( $office_entry['projects'] as $office_p ) : ?>
				<a class="nav-link" href="<?php echo esc_url( $office_p['url'] ); ?>"<?php echo $office_p['id'] === $office_open_id ? ' aria-current="page"' : ''; ?>><?php echo esc_html( $office_p['title'] ); ?> <span class="count"><?php echo (int) $office_p['tasks']; ?></span></a>
			<?php endforeach; ?>
		</div>
	<?php endforeach; ?>
	<a class="btn btn--soft" href="<?php echo esc_url( home_url( '/#new-project' ) ); ?>" data-new-project-link><?php echo office_icon( 'plus' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Создать проект</a>
</aside>
