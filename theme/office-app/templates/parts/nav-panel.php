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
$office_manage  = office_can_manage();
$office_groups  = $office_manage ? office_grouped_projects() : array();
$office_flat    = $office_manage ? array() : Office\Core\Projects::visible( get_current_user_id() );
?>
<aside class="nav-panel" id="nav-panel" aria-label="Проекты">
	<div class="nav-panel__title">
		Проекты
		<button class="icon-btn" type="button" aria-label="Скрыть список" title="Скрыть список" data-nav-close><?php echo office_icon( 'x' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
	</div>
	<form class="nav-search" role="search" method="get" action="<?php echo esc_url( home_url( '/search/' ) ); ?>">
		<label class="sr" for="nav-search-q"><?php echo $office_manage ? 'Поиск по задачам, постам и карточкам' : 'Поиск по задачам и постам'; ?></label>
		<input class="input" id="nav-search-q" type="search" name="q" placeholder="Поиск" maxlength="200" autocomplete="off" enterkeyhint="search">
	</form>
	<?php if ( ! $office_groups && ! $office_flat ) : ?>
		<p class="nav-panel__empty">Проектов пока нет.</p>
	<?php endif; ?>
	<?php foreach ( $office_groups as $office_entry ) : ?>
		<div class="nav-group" data-nav-group="<?php echo (int) $office_entry['group']['id']; ?>" data-open>
			<h2 class="nav-group__head"><button class="nav-group__name" type="button" aria-expanded="true" data-nav-group-toggle><?php echo esc_html( $office_entry['group']['name'] ); ?><?php echo office_icon( 'chev-right', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?><span class="count"><?php echo count( $office_entry['projects'] ); ?></span></button></h2>
			<?php foreach ( $office_entry['projects'] as $office_p ) : ?>
				<a class="nav-link" data-nav-project="<?php echo (int) $office_p['id']; ?>" href="<?php echo esc_url( $office_p['url'] ); ?>"<?php echo $office_p['id'] === $office_open_id ? ' aria-current="page"' : ''; ?>><?php echo esc_html( $office_p['title'] ); ?> <?php echo ! empty( $office_p['unread'] ) ? '<span class="nav-new" role="img" aria-label="Есть непрочитанное" title="Есть непрочитанные комментарии"></span>' : '<span class="count">' . (int) $office_p['tasks'] . '</span>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></a>
			<?php endforeach; ?>
		</div>
	<?php endforeach; ?>
	<?php if ( $office_flat ) : ?>
		<div class="nav-group">
			<?php foreach ( $office_flat as $office_p ) : ?>
				<a class="nav-link" href="<?php echo esc_url( $office_p['url'] ); ?>"<?php echo (int) $office_p['id'] === $office_open_id ? ' aria-current="page"' : ''; ?>><?php echo esc_html( $office_p['title'] ); ?> <?php echo ! empty( $office_p['unread'] ) ? '<span class="nav-new" role="img" aria-label="Есть непрочитанное" title="Есть непрочитанные комментарии"></span>' : '<span class="count">' . (int) $office_p['tasks'] . '</span>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></a>
			<?php endforeach; ?>
		</div>
	<?php endif; ?>
	<?php if ( $office_manage ) : ?>
		<button class="btn btn--soft nav-panel__focus" type="button" data-focus-free><?php echo office_icon( 'timer' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Фокус-таймер</button>
		<a class="btn btn--soft" href="<?php echo esc_url( home_url( '/#new-project' ) ); ?>" data-new-project-link><?php echo office_icon( 'plus' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Создать проект</a>
	<?php endif; ?>
</aside>
