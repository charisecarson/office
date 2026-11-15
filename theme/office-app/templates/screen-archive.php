<?php
/**
 * Архив: проекты и узлы с путём и датой. Вернуть, удалить навсегда.
 *
 * @package Office\App
 *
 * @var array<string,mixed> $args Экран.
 */

defined( 'ABSPATH' ) || exit;

$office_items    = $args['data']['items'];
$office_projects = array_values( array_filter( $office_items, static fn( $i ) => 0 === $i['depth'] ) );
$office_nodes    = array_values( array_filter( $office_items, static fn( $i ) => 0 !== $i['depth'] ) );
$office_kinds    = array(
	0 => 'Проект',
	1 => 'Направление',
	2 => 'Задача',
);

$office_row = static function ( array $item ) use ( $office_kinds ): void {
	$kind    = $office_kinds[ $item['depth'] ] ?? 'Подзадача';
	$path    = implode( ' / ', array_column( $item['path'], 'title' ) );
	$blocked = $item['blocked'];
	$details = array( $kind );
	if ( $path ) {
		$details[] = $path;
	}
	$details[] = office_when( $item['archived_at'] );
	$inside    = array();
	if ( $item['inside']['directions'] ) {
		$inside[] = office_count( $item['inside']['directions'], 'направление', 'направления', 'направлений' );
	}
	if ( $item['inside']['tasks'] ) {
		$inside[] = $item['depth'] >= 2
			? office_count( $item['inside']['tasks'], 'подзадача', 'подзадачи', 'подзадач' )
			: office_tasks_word( $item['inside']['tasks'] );
	}
	if ( $inside ) {
		$details[] = 'внутри ' . implode( ', ', $inside );
	}
	?>
	<li class="row arow" data-id="<?php echo (int) $item['id']; ?>" data-depth="<?php echo (int) $item['depth']; ?>" data-title="<?php echo esc_attr( $item['title'] ); ?>" data-inside="<?php echo esc_attr( implode( ', ', $inside ) ); ?>" data-inside-dirs="<?php echo (int) $item['inside']['directions']; ?>" data-inside-tasks="<?php echo (int) $item['inside']['tasks']; ?>"<?php echo $blocked ? ' data-blocked-by="' . (int) $blocked['id'] . '"' : ''; ?>>
		<span class="arow__body">
			<span class="arow__title"><?php echo esc_html( $item['title'] ); ?></span>
			<span class="arow__meta">
				<?php echo esc_html( implode( ' · ', $details ) ); ?>
				<?php if ( $blocked ) : ?>
					<br><span class="arow__note"><?php echo esc_html( 'В архиве вместе с «' . $blocked['title'] . '». Сначала верни его.' ); ?></span>
				<?php endif; ?>
			</span>
		</span>
		<button class="btn btn--soft btn--sm" type="button" data-restore<?php disabled( (bool) $blocked ); ?>>Вернуть</button>
		<button class="icon-btn icon-btn--sm arow__delete" type="button" data-delete aria-label="<?php echo esc_attr( 'Удалить навсегда «' . $item['title'] . '»' ); ?>" title="Удалить навсегда"><?php echo office_icon( 'trash' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
	</li>
	<?php
};
?>
<main class="main" id="main">
	<div class="page">

		<header class="page-head">
			<div class="page-head__top">
				<?php echo office_nav_toggle(); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
				<div class="page-head__actions">
					<button class="btn btn--soft btn--sm" type="button" data-purge aria-label="Очистить архив" title="Очистить архив"<?php echo $office_items ? '' : ' hidden'; ?>><?php echo office_icon( 'trash', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?><span class="btn__label">Очистить архив</span></button>
				</div>
			</div>
			<div class="page-head__title-row">
				<h1 class="page-title">Архив</h1>
			</div>
			<p class="page-head__meta" data-archive-meta>
				<?php echo esc_html( $office_items ? 'Вернуть можно всё. Удаление — только отсюда и без возврата.' : 'В архиве пусто.' ); ?>
			</p>
		</header>

		<?php if ( $office_projects ) : ?>
			<section class="group" aria-labelledby="ar-projects-title" data-archive-group>
				<div class="block__head">
					<h2 class="section-title" id="ar-projects-title">Проекты <span class="count" data-archive-count><?php echo count( $office_projects ); ?></span></h2>
				</div>
				<ul class="panel">
					<?php array_map( $office_row, $office_projects ); ?>
				</ul>
			</section>
		<?php endif; ?>

		<?php if ( $office_nodes ) : ?>
			<section class="group" aria-labelledby="ar-nodes-title" data-archive-group>
				<div class="block__head">
					<h2 class="section-title" id="ar-nodes-title">Направления и задачи <span class="count" data-archive-count><?php echo count( $office_nodes ); ?></span></h2>
				</div>
				<ul class="panel">
					<?php array_map( $office_row, $office_nodes ); ?>
				</ul>
			</section>
		<?php endif; ?>

	</div>
</main>

<dialog class="dialog" data-delete-dialog aria-labelledby="del-title" aria-describedby="del-text">
	<form class="dialog__form" method="dialog">
		<div class="dialog__body">
			<h2 class="dialog__title" id="del-title">Удалить навсегда?</h2>
			<p class="dialog__text" id="del-text" data-delete-text></p>
			<label class="field" data-confirm-field hidden>
				<span class="field__label" data-confirm-label></span>
				<input class="input" type="text" name="confirm" autocomplete="off" spellcheck="false">
			</label>
			<p class="form-msg" role="alert" hidden data-form-msg></p>
		</div>
		<div class="dialog__foot">
			<button class="btn btn--ghost" type="button" data-dialog-close>Отменить</button>
			<button class="btn btn--danger" type="submit" value="delete">Удалить навсегда</button>
		</div>
	</form>
</dialog>
