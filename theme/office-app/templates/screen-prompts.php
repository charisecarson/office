<?php
/**
 * Доска промтов задачи: общие промты, частные с отметками «запущен» и «улучшен», дополнительные.
 * У каждого промта «Копировать»; общий с частным не склеивается (DECISIONS № 257).
 *
 * @package Office\App
 *
 * @var array<string,mixed> $args Экран.
 */

defined( 'ABSPATH' ) || exit;

$office_task    = $args['data']['task'];
$office_project = $args['data']['project'];
$office_path    = $args['data']['path'];
$office_id      = (int) $office_task['id'];
$office_by_kind = array_fill_keys( array_keys( OFFICE_APP_PROMPT_KINDS ), array() );
foreach ( $args['data']['items'] as $office_item ) {
	$office_by_kind[ $office_item['kind'] ][] = $office_item;
}
$office_private  = $office_by_kind['private'];
$office_total    = count( $office_private );
$office_used     = count( array_filter( $office_private, static fn( $i ) => $i['used'] ) );
$office_improved = count( array_filter( $office_private, static fn( $i ) => $i['improved'] ) );
$office_filters  = array(
	'all'  => 'Все',
	'new'  => 'Не начаты',
	'work' => 'В работе',
	'done' => 'Готово',
);
$office_hints    = array(
	'common'  => 'Общих промтов пока нет. Сюда кладут то, что идёт в начало каждого чата.',
	'private' => 'Частных промтов пока нет. Это промты серии: у каждого свои отметки, ссылка на чат и заметка.',
	'extra'   => 'Дополнительных промтов пока нет. Сюда кладут то, что отправляют в тот же чат позже.',
);
?>
<main class="main" id="main" data-prompts data-task="<?php echo (int) $office_id; ?>" data-project="<?php echo (int) $office_project['id']; ?>">
	<div class="page page--wide">

		<header class="page-head">
			<div class="page-head__top">
				<?php echo office_nav_toggle(); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
				<nav aria-label="Путь">
					<ol class="crumbs">
						<?php foreach ( $office_path as $office_a ) : ?>
							<li><a href="<?php echo esc_url( $office_a['url'] ); ?>"><?php echo esc_html( $office_a['title'] ); ?></a></li>
						<?php endforeach; ?>
					</ol>
				</nav>
				<div class="page-head__actions">
					<?php office_export_menu( $office_id ); ?>
					<button class="btn btn--soft btn--sm" type="button" data-import title="Импорт из Markdown"><?php echo office_icon( 'import', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?><span class="btn__label">Импорт из Markdown</span></button>
				</div>
			</div>

			<div class="page-head__title-row">
				<h1 class="page-title"><?php echo esc_html( $office_task['title'] ); ?></h1>
			</div>

			<?php office_task_tabs( $office_task, 'prompts' ); ?>
		</header>

		<?php foreach ( OFFICE_APP_PROMPT_KINDS as $office_kind => $office_words ) : ?>
			<?php $office_list = $office_by_kind[ $office_kind ]; ?>
			<section class="pboard" data-prompt-section="<?php echo esc_attr( $office_kind ); ?>" aria-labelledby="pb-<?php echo esc_attr( $office_kind ); ?>">
				<div class="pboard__head">
					<h2 class="section-title" id="pb-<?php echo esc_attr( $office_kind ); ?>"><?php echo esc_html( $office_words[0] ); ?> <span class="count" data-prompt-count><?php echo count( $office_list ); ?></span></h2>
					<?php if ( 'private' === $office_kind ) : ?>
						<div class="pboard__progress" data-prompt-progress<?php echo $office_total ? '' : ' hidden'; ?>>
							<span data-progress-used><?php echo esc_html( sprintf( 'Запущено %d из %d', $office_used, $office_total ) ); ?></span>
							<span data-progress-improved><?php echo esc_html( sprintf( 'Улучшено %d из %d', $office_improved, $office_total ) ); ?></span>
							<span class="pbar" role="img" aria-label="Прогресс по частным промтам"><i class="pbar__done" data-bar-done style="width:<?php echo esc_attr( (string) ( $office_total ? round( 100 * $office_improved / $office_total, 2 ) : 0 ) ); ?>%"></i><i class="pbar__work" data-bar-work style="width:<?php echo esc_attr( (string) ( $office_total ? round( 100 * ( $office_used - $office_improved ) / $office_total, 2 ) : 0 ) ); ?>%"></i></span>
						</div>
					<?php endif; ?>
					<button class="btn btn--soft btn--sm" type="button" data-prompt-add="<?php echo esc_attr( $office_kind ); ?>"><?php echo office_icon( 'plus', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Добавить промт</button>
				</div>

				<?php if ( 'private' === $office_kind ) : ?>
					<div class="picks pboard__filters" role="radiogroup" aria-label="Фильтр по отметкам" data-prompt-filters<?php echo $office_total ? '' : ' hidden'; ?>>
						<?php foreach ( $office_filters as $office_key => $office_label ) : ?>
							<label class="chip chip--pick"><input class="sr" type="radio" name="prompt-filter" value="<?php echo esc_attr( $office_key ); ?>"<?php checked( 'all', $office_key ); ?>><?php echo esc_html( $office_label ); ?> <span class="count" data-filter-count="<?php echo esc_attr( $office_key ); ?>"></span></label>
						<?php endforeach; ?>
					</div>
					<div class="ptable" data-prompt-list="private">
						<?php array_map( 'office_prompt_row', $office_list ); ?>
					</div>
					<p class="empty pboard__empty" data-prompt-filtered hidden>В этом списке пока пусто.</p>
				<?php else : ?>
					<div class="pcards" data-prompt-list="<?php echo esc_attr( $office_kind ); ?>">
						<?php array_map( 'office_prompt_card', $office_list ); ?>
					</div>
				<?php endif; ?>
				<p class="empty pboard__empty" data-prompt-empty<?php echo $office_list ? ' hidden' : ''; ?>><?php echo esc_html( $office_hints[ $office_kind ] ); ?></p>
			</section>
		<?php endforeach; ?>

	</div>
</main>

<template data-prompt-template="card"><?php office_prompt_card( office_blank_prompt( 'common' ) ); ?></template>
<template data-prompt-template="row"><?php office_prompt_row( office_blank_prompt( 'private' ) ); ?></template>
