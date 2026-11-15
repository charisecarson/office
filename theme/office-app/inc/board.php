<?php
/**
 * Вывод канбана: карточка задачи. Тот же вывод читают скрипты: порядок и статус они меняют атрибутами.
 *
 * @package Office\App
 */

defined( 'ABSPATH' ) || exit;

/**
 * Карточка: название-ссылка, метка, направление, прогресс чек-листа, подзадачи «готово / всего», кнопка меню статуса.
 *
 * @param array<string,mixed> $card Карточка из Board::get().
 */
function office_board_card( array $card ): void {
	$id     = (int) $card['id'];
	$status = (string) $card['status'];
	$flag   = (string) $card['flag'];
	$check  = $card['checklist'];
	$subs   = $card['subtasks'];

	printf(
		'<li class="card" data-id="%d" data-status="%s" data-direction="%d"%s>',
		(int) $id,
		esc_attr( $status ),
		(int) $card['direction']['id'],
		'done' === $status ? ' data-done' : ''
	);
	echo '<div class="card__top">';
	printf( '<a class="card__title" href="%s" data-title>%s</a>', esc_url( $card['url'] ), esc_html( (string) $card['title'] ) );
	if ( 'none' !== $flag && isset( OFFICE_APP_FLAGS[ $flag ] ) ) {
		printf(
			'<span class="row__flag"><svg class="icon icon--sm flag" data-flag="%1$s" role="img" aria-label="%2$s"><title>%2$s</title><use href="#i-flag"/></svg></span>',
			esc_attr( $flag ),
			esc_attr( OFFICE_APP_FLAGS[ $flag ] )
		);
	}
	echo '</div>';
	printf( '<p class="card__dir">%s</p>', esc_html( (string) $card['direction']['title'] ) );

	if ( $check['total'] > 0 || $subs['total'] > 0 ) {
		echo '<div class="card__meta" data-meta>';
		if ( $check['total'] > 0 ) {
			printf(
				'<span class="row__sub row__sub--check" data-card-check title="%s"><span class="progress progress--mini"><span class="progress__bar" style="width:%s%%"></span></span><span data-card-check-text>%d/%d</span></span>',
				esc_attr( sprintf( 'Чек-лист: %d из %d', $check['done'], $check['total'] ) ),
				esc_attr( (string) round( 100 * $check['done'] / $check['total'], 2 ) ),
				(int) $check['done'],
				(int) $check['total']
			);
		}
		if ( $subs['total'] > 0 ) {
			printf(
				'<span class="row__sub row__sub--tree" title="%s">%s%d/%d</span>',
				esc_attr( sprintf( 'Подзадачи: готово %d из %d', $subs['done'], $subs['total'] ) ),
				office_icon( 'list-tree', 'icon--sm' ), // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
				(int) $subs['done'],
				(int) $subs['total']
			);
		}
		echo '</div>';
	}

	printf(
		'<button class="icon-btn icon-btn--sm card__menu" type="button" data-card-menu aria-haspopup="menu" aria-expanded="false" aria-label="%s" title="Изменить статус">%s</button>',
		esc_attr( 'Статус задачи «' . $card['title'] . '»: ' . ( OFFICE_APP_STATUSES[ $status ] ?? '' ) . '. Изменить' ),
		office_icon( 'more', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	echo '</li>';
}
