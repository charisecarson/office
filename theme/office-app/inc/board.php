<?php
/**
 * Вывод канбана (макет `board.*`): колонка и карточка. Тот же вывод читают скрипты: порядок, статус и закрепление они меняют атрибутами.
 *
 * @package Office\App
 */

defined( 'ABSPATH' ) || exit;

/**
 * Карточка: название-ссылка, булавка закреплённой, меню «…» и ручка порядка, направление мелким шрифтом, ниже строка меток:
 * срок, значок «Скрыто от клиентов», счётчики чек-листа и подзадач (при наведении) и метка текстом справа.
 *
 * @param array<string,mixed> $card Карточка из Board::get().
 */
function office_board_card( array $card ): void {
	$id     = (int) $card['id'];
	$status = (string) $card['status'];
	$flag   = (string) $card['flag'];
	$subs   = $card['subtasks'];
	$check  = $card['checklist'];
	$title  = (string) $card['title'];
	$pinned = ! empty( $card['pinned'] );

	printf(
		'<li class="bc" data-id="%d" data-status="%s" data-direction="%d"%s%s%s>',
		(int) $id,
		esc_attr( $status ),
		(int) $card['direction']['id'],
		'done' === $status ? ' data-done' : '',
		$pinned ? ' data-pinned' : '',
		! empty( $card['client_hidden'] ) ? ' data-client-hidden' : ''
	);
	echo '<div class="bc__top">';
	printf( '<a class="bc__t" href="%s" data-title draggable="false">%s</a>', esc_url( $card['url'] ), esc_html( $title ) );
	printf(
		'<span class="tr__pin" data-pin-mark role="img" aria-label="Закреплено" title="Закреплено"%s>%s</span>',
		$pinned ? '' : ' hidden',
		office_icon( 'pin', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	printf(
		'<button class="icon-btn bc__more" type="button" data-card-menu aria-haspopup="menu" aria-expanded="false" aria-label="%s" title="Действия; Alt + стрелки — переместить">%s</button>',
		esc_attr( 'Действия с задачей «' . $title . '». Alt + стрелки — переместить' ),
		office_icon( 'more', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	printf(
		'<button class="bc__grip" type="button" data-card-grip aria-label="%s" title="Перетащи. С клавиатуры: Alt + стрелки">%s</button>',
		esc_attr( 'Порядок «' . $title . '»: стрелки меняют место' ),
		office_icon( 'grip', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	echo '</div>';
	printf( '<p class="bc__dir">%s</p>', esc_html( (string) $card['direction']['title'] ) );

	echo '<div class="bc__m" data-meta>';
	echo office_due_chip( $card['due_on'] ?? null, $status ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	echo office_hide_mark(); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	printf(
		'<span class="due bc__h" data-card-check%s>%s<span data-card-check-text>%s</span></span>',
		$check['total'] > 0 ? ' title="' . esc_attr( sprintf( 'Чек-лист: %d из %d', $check['done'], $check['total'] ) ) . '"' : ' hidden',
		office_icon( 'list', 'icon--sm' ), // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		$check['total'] > 0 ? (int) $check['done'] . '/' . (int) $check['total'] : ''
	);
	printf(
		'<span class="due bc__h" data-card-subs%s>%s%s</span>',
		$subs['total'] > 0 ? ' title="' . esc_attr( sprintf( 'Подзадачи: готово %d из %d', $subs['done'], $subs['total'] ) ) . '"' : ' hidden',
		$subs['total'] > 0 ? office_icon( 'list-tree', 'icon--sm' ) : '', // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		$subs['total'] > 0 ? (int) $subs['done'] . '/' . (int) $subs['total'] : ''
	);
	if ( 'none' !== $flag && isset( OFFICE_APP_FLAGS[ $flag ] ) ) {
		printf( '<span class="bc__f" data-card-flag>%s</span>', office_flag_mark( $flag ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	}
	echo '</div>';
	echo '</li>';
}
