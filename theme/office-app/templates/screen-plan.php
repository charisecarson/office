<?php
/**
 * План (экран 13): сквозной список дел и мастер «Разобрать дела». Только владелица (DECISIONS № 320–324).
 *
 * @package Office\App
 *
 * @var array<string,mixed> $args Экран.
 */

defined( 'ABSPATH' ) || exit;

$office_labels = array(
	'do'    => 'Делать сейчас',
	'quick' => 'Быстро закрыть',
	'plan'  => 'Запланировать',
	'drop'  => 'Можно отложить',
);
$office_items  = $args['data']['items'];
$office_main   = array_values( array_filter( $office_items, static fn( $i ) => 'drop' !== $i['sector'] ) );
$office_late   = array_values( array_filter( $office_items, static fn( $i ) => 'drop' === $i['sector'] ) );
$office_done   = count( array_filter( $office_items, static fn( $i ) => $i['done'] ) );

$office_row = static function ( array $item ) use ( $office_labels ): void {
	$office_steps_done = count( array_filter( $item['steps'], static fn( $step ) => $step['done'] ) );
	?>
		<li class="pitem" data-plan-item="<?php echo (int) $item['id']; ?>" data-sector="<?php echo esc_attr( $item['sector'] ); ?>"<?php echo $item['done'] ? ' data-done' : ''; ?>>
			<div class="pitem__head">
				<button class="icon-btn icon-btn--sm pitem__grip" type="button" data-plan-grip aria-label="<?php echo esc_attr( 'Порядок: ' . $item['title'] ); ?>" title="Перетащить. Alt + ↑ / ↓ — порядок"><?php echo office_icon( 'grip', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
				<input class="check" type="checkbox" aria-label="<?php echo esc_attr( 'Сделано: ' . $item['title'] ); ?>" data-plan-done<?php checked( $item['done'] ); ?>>
				<span class="pitem__num" aria-hidden="true"></span>
				<span class="row__text pitem__title" data-plan-title><?php echo esc_html( $item['title'] ); ?></span>
				<span class="pitem__prog" data-plan-prog<?php echo $item['steps'] ? '' : ' hidden'; ?>><?php echo (int) $office_steps_done; ?>/<?php echo count( $item['steps'] ); ?></span>
				<span class="pitem__sector"><?php echo esc_html( $office_labels[ $item['sector'] ] ); ?></span>
				<?php $office_late_row = 'drop' === $item['sector']; ?>
				<button class="icon-btn icon-btn--sm" type="button" data-plan-step-add aria-label="<?php echo esc_attr( 'Добавить шаг: ' . $item['title'] ); ?>" title="Добавить шаг"><?php echo office_icon( 'plus' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
				<button class="icon-btn icon-btn--sm" type="button" data-plan-move aria-label="<?php echo esc_attr( ( $office_late_row ? 'Вернуть в работу: ' : 'Отложить: ' ) . $item['title'] ); ?>" title="<?php echo $office_late_row ? 'Вернуть в работу' : 'Отложить'; ?>"><?php echo office_icon( $office_late_row ? 'arrow-up-right' : 'clock' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
				<button class="icon-btn icon-btn--sm" type="button" data-plan-delete aria-label="<?php echo esc_attr( 'Убрать из плана: ' . $item['title'] ); ?>" title="Убрать из плана"><?php echo office_icon( 'trash' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
			</div>
			<ul class="pitem__steps" data-plan-steps>
				<?php foreach ( $item['steps'] as $office_step ) : ?>
					<li class="row pstep" data-plan-step="<?php echo (int) $office_step['id']; ?>"<?php echo $office_step['done'] ? ' data-done' : ''; ?>>
						<button class="icon-btn icon-btn--sm pstep__grip" type="button" data-plan-step-grip aria-label="<?php echo esc_attr( 'Порядок шага: ' . $office_step['text'] ); ?>" title="Перетащить. Alt + ↑ / ↓ — порядок"><?php echo office_icon( 'grip', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
						<input class="check" type="checkbox" aria-label="<?php echo esc_attr( 'Шаг: ' . $office_step['text'] ); ?>" data-plan-step-done<?php checked( $office_step['done'] ); ?>>
						<span class="row__text" data-plan-step-text title="Нажми, чтобы изменить"><?php echo esc_html( $office_step['text'] ); ?></span>
						<button class="icon-btn icon-btn--sm" type="button" data-plan-step-delete aria-label="<?php echo esc_attr( 'Убрать шаг: ' . $office_step['text'] ); ?>" title="Убрать шаг"><?php echo office_icon( 'trash' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
					</li>
				<?php endforeach; ?>
			</ul>
		</li>
	<?php
};
?>
<main class="main plan" id="main" data-plan>
	<div class="page">

		<header class="page-head">
			<div class="page-head__top">
				<?php echo office_nav_toggle(); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
				<div class="page-head__actions">
					<button class="btn btn--primary btn--sm" type="button" data-plan-start aria-label="Разобрать дела" title="Разобрать дела"><?php echo office_icon( 'plus', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?><span class="btn__label">Разобрать дела</span></button>
				</div>
			</div>
			<div class="page-head__title-row">
				<h1 class="page-title">План</h1>
			</div>
			<p class="page-head__meta">Дела из разных проектов и вне сайта в порядке выполнения.</p>
		</header>

		<div data-plan-list>
			<section class="plan-block" aria-labelledby="plan-now">
				<div class="plan-block__head">
					<h2 class="section-title" id="plan-now">Что делать <span class="count" data-plan-count="main"><?php echo count( $office_main ); ?></span></h2>
					<button class="btn btn--ghost btn--sm" type="button" data-plan-clear<?php echo $office_done ? '' : ' hidden'; ?>>Убрать выполненные <span class="count" data-plan-done-count><?php echo (int) $office_done; ?></span></button>
				</div>
				<ol class="plan-list" data-plan-main>
					<?php foreach ( $office_main as $office_item ) : ?>
						<?php $office_row( $office_item ); ?>
					<?php endforeach; ?>
				</ol>
				<div class="plan-empty" data-plan-empty-all<?php echo $office_items ? ' hidden' : ''; ?>>
					<p>План пуст. Добавь дело строкой ниже или выпиши всё сразу: мастер спросит про срок, важность и время и расставит дела по порядку.</p>
					<button class="btn btn--primary" type="button" data-plan-start>Разобрать дела</button>
				</div>
				<p class="plan-empty" data-plan-empty-main<?php echo ( $office_items && ! $office_main ) ? '' : ' hidden'; ?>>Здесь пока ничего.</p>
				<form class="plan-add" data-plan-add>
					<label class="sr" for="plan-add-input">Новое дело</label>
					<input class="input" id="plan-add-input" type="text" maxlength="255" autocomplete="off" placeholder="Добавить дело" data-plan-add-input>
					<button class="btn btn--soft" type="submit">Добавить</button>
				</form>
			</section>

			<section class="plan-block" aria-labelledby="plan-later"<?php echo $office_late ? '' : ' hidden'; ?> data-plan-late-block>
				<h2 class="section-title" id="plan-later">Можно отложить <span class="count" data-plan-count="late"><?php echo count( $office_late ); ?></span></h2>
				<ul class="plan-list" data-plan-late>
					<?php foreach ( $office_late as $office_item ) : ?>
						<?php $office_row( $office_item ); ?>
					<?php endforeach; ?>
				</ul>
			</section>
		</div>

		<section class="wiz" data-plan-wizard hidden aria-label="Разобрать дела"></section>

	</div>
</main>
