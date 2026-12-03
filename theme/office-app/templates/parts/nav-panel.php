<?php
/**
 * Панель проектов по группам рядом с рельсой. Открывается кнопкой «Проекты»; у проекта точка статуса и число задач.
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
$office_link    = static function ( array $project ) use ( $office_open_id ): void {
	$color = in_array( $project['color'] ?? '', Office\Core\Projects::STATUSES, true ) ? $project['color'] : 'none';
	printf(
		'<a class="nav-link" data-nav-project="%1$d" href="%2$s"%3$s><span class="st-dot" data-status="%4$s" aria-hidden="true"></span><span class="nav-link__t">%5$s</span> %6$s</a>',
		(int) $project['id'],
		esc_url( $project['url'] ),
		(int) $project['id'] === $office_open_id ? ' aria-current="page"' : '',
		esc_attr( $color ),
		esc_html( $project['title'] ),
		! empty( $project['unread'] )
			? '<span class="nav-new" role="img" aria-label="Есть непрочитанное" title="Есть непрочитанные комментарии"></span>'
			: '<span class="count">' . (int) $project['tasks'] . '</span>'
	);
};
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
	<div class="nav-panel__list">
		<?php if ( ! $office_groups && ! $office_flat ) : ?>
			<p class="nav-panel__empty">Проектов пока нет.</p>
		<?php endif; ?>
		<?php foreach ( $office_groups as $office_entry ) : ?>
			<div class="nav-group" data-nav-group="<?php echo (int) $office_entry['group']['id']; ?>" data-open>
				<h2 class="nav-group__head"><button class="nav-group__name" type="button" aria-expanded="true" data-nav-group-toggle><?php echo esc_html( $office_entry['group']['name'] ); ?><?php echo office_icon( 'chev-right', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?><span class="count"><?php echo count( $office_entry['projects'] ); ?></span></button></h2>
				<?php array_map( $office_link, $office_entry['projects'] ); ?>
			</div>
		<?php endforeach; ?>
		<?php if ( $office_flat ) : ?>
			<div class="nav-group" data-open>
				<?php array_map( $office_link, $office_flat ); ?>
			</div>
		<?php endif; ?>
	</div>
	<div class="nav-panel__foot">
		<?php if ( $office_manage ) : ?>
			<button class="btn nav-panel__focus" type="button" data-focus-free><?php echo office_icon( 'timer' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Фокус-таймер</button>
		<?php endif; ?>
		<a class="btn" href="<?php echo esc_url( home_url( $office_manage ? '/projects/' : '/' ) ); ?>"><?php echo office_icon( 'projects' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Все проекты</a>
		<?php if ( $office_manage ) : ?>
			<a class="btn" href="<?php echo esc_url( home_url( '/projects/#new-project' ) ); ?>" data-new-project-link><?php echo office_icon( 'plus' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Создать проект</a>
		<?php endif; ?>
	</div>
</aside>
