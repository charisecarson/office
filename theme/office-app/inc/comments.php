<?php
/**
 * Обсуждение задачи и метки непрочитанного (шаг 6.2; DECISIONS № 292–302). Одна разметка для владелицы и клиента.
 *
 * @package Office\App
 */

defined( 'ABSPATH' ) || exit;

/**
 * Метка комментариев в строке задачи: чёрная «таблетка» с числом непрочитанных, контурная — непрочитанное в подзадачах,
 * серый значок — комментарии есть, все прочитаны. Пустое место, если комментариев нет.
 *
 * @param array<string,mixed> $node Узел с ключом comments.
 */
function office_talk_pill( array $node ): string {
	$c      = $node['comments'] ?? array();
	$unread = (int) ( $c['unread'] ?? 0 );
	$below  = (int) ( $c['below'] ?? 0 );
	$total  = (int) ( $c['total'] ?? 0 );
	if ( $unread > 0 ) {
		$mod   = ' talk--new';
		$n     = $unread;
		$title = 'Непрочитанных комментариев: ' . $n;
	} elseif ( $below > 0 ) {
		$mod   = ' talk--agg';
		$n     = $below;
		$title = 'Непрочитанные комментарии в подзадачах: ' . $n;
	} elseif ( $total > 0 ) {
		$mod   = '';
		$n     = $total;
		$title = 'Комментариев: ' . $n;
	} else {
		return '<span class="row__sub row__sub--talk"></span>';
	}
	return sprintf( '<span class="row__sub row__sub--talk%s" title="%s">%s%d</span>', $mod, esc_attr( $title ), office_icon( 'message', 'icon--sm' ), $n ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
}

/**
 * Есть ли в задаче или под ней непрочитанное: строка выделяется полужирным.
 *
 * @param array<string,mixed> $node Узел с ключом comments.
 */
function office_talk_is_new( array $node ): bool {
	return ( (int) ( $node['comments']['unread'] ?? 0 ) + (int) ( $node['comments']['below'] ?? 0 ) ) > 0;
}

/**
 * Метка «N новых» в шапке группы и в строке проекта.
 *
 * @param int $n Сколько непрочитанных.
 */
function office_new_pill( int $n ): string {
	if ( $n <= 0 ) {
		return '';
	}
	$word = 1 === $n % 10 && 11 !== $n % 100 ? 'новый' : 'новых';
	return '<span class="pill pill--new">' . (int) $n . ' ' . $word . '</span>';
}

/**
 * Непрочитанное в группе: всё, что лежит в её задачах и подзадачах.
 *
 * @param array<string,mixed> $dir Направление из Nodes::tree().
 */
function office_dir_unread( array $dir ): int {
	return (int) array_sum( array_map( static fn( $t ) => (int) $t['comments']['unread'] + (int) $t['comments']['below'], $dir['children'] ) );
}

/**
 * Один комментарий: кружок с буквой имени, имя, «клиент», время, «Прочитано» / «Не прочитано» у своего и меню «…» (Править —
 * свой непрочитанный, Удалить — свой или любой у владелицы). Раскладка та же, что строит скрипт (src/js/comments.js).
 *
 * @param array<string,mixed> $c      Комментарий из Comments::for_node().
 * @param bool                $manage Читает владелица.
 */
function office_comment_item( array $c, bool $manage ): void {
	$full   = (string) $c['author']['name'];
	$name   = $c['mine'] && ! $manage ? 'Вы' : $full;
	$role   = $manage && $c['author']['client'] ? '<span class="cmt__role">клиент</span>' : '';
	$edit   = $c['mine'] && ! $c['read'];
	$delete = $manage || $edit;
	$letter = function_exists( 'mb_substr' ) ? mb_strtoupper( mb_substr( $full, 0, 1 ) ) : strtoupper( substr( $full, 0, 1 ) );
	printf(
		'<article class="cmt%s%s" data-comment="%d"%s%s><span class="av%s" aria-hidden="true">%s</span><div class="cmt__c"><div class="cmt__bar"><span class="cmt__author">%s%s<small>%s</small></span><span class="cmt__meta" data-cmt-meta>',
		$c['mine'] ? ' cmt--own' : '',
		$c['new'] ? ' is-new' : '',
		(int) $c['id'],
		$edit ? ' data-can-edit' : '',
		$delete ? ' data-can-delete' : '',
		$c['mine'] ? '' : ' av--c',
		esc_html( $letter ),
		esc_html( $name ),
		$role, // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- константа.
		esc_html( office_when( $c['created_at'] ) )
	);
	if ( $c['mine'] ) {
		echo $c['read'] ? '<span class="cmt__state">' . office_icon( 'check', 'icon--sm' ) . 'Прочитано</span>' : '<span class="cmt__state">Не прочитано</span>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	}
	if ( $edit || $delete ) {
		echo '<button class="icon-btn cmt__m" type="button" data-cmt-menu aria-haspopup="menu" aria-expanded="false" aria-label="Действия с комментарием" title="Действия с комментарием">' . office_icon( 'more' ) . '</button>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	}
	echo '</span></div>';
	echo '<div class="cmt__body prose" data-cmt-body>' . $c['view'] . '</div></div></article>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- HTML прошёл Sanitizer.
}

/**
 * Блок «Обсуждение»: лента, линия «Новые» перед первым непрочитанным и место для редактора (его монтирует скрипт). На экране
 * задачи владелицы блок — вкладка (`$tabbed`): заголовка нет, «Новых: N» и «К новым» стоят в плашке навигации.
 *
 * @param int  $node_id Задача.
 * @param bool $manage  Читает владелица.
 * @param bool $tabbed  Блок во вкладке экрана задачи.
 */
function office_comments_block( int $node_id, bool $manage, bool $tabbed = false ): void {
	$thread   = Office\Core\Comments::for_node( $node_id, get_current_user_id() );
	$top      = $thread['items'] ? (int) end( $thread['items'] )['id'] : 0;
	$archived = false;
	$node     = Office\Core\Nodes::row( $node_id );
	if ( $node && Office\Core\Nodes::is_hidden( $node ) ) {
		$archived = true;
	}
	printf(
		'<section class="talk%s" id="talk"%s data-talk="%d" data-manage="%d" data-last-id="%d" data-last-read="%d" aria-label="Обсуждение">',
		$tabbed ? ' talk--t' : '',
		$tabbed ? ' data-pane="talk"' : '',
		(int) $node_id,
		$manage ? 1 : 0,
		(int) $top,
		(int) $thread['last_read']
	);
	if ( ! $tabbed ) {
		echo '<div class="feed__head"><h2 class="section-title">Обсуждение</h2><span data-talk-pill>' . office_new_pill( (int) $thread['unread'] ) . '</span>' . ( $thread['unread'] > 0 ? '<a class="text-link talk__jump" href="#" data-talk-jump>' . office_icon( 'arrow-down', 'icon--sm' ) . 'К новым</a>' : '' ) . '</div>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	}
	echo '<div class="talk__list" data-talk-list>';
	if ( ! $thread['items'] ) {
		echo '<p class="talk__empty" data-talk-empty>' . esc_html( $manage ? 'Переписки пока нет. Первый комментарий увидят клиенты проекта.' : 'Здесь можно задать вопрос по задаче. Ответ придёт на почту.' ) . '</p>';
	}
	$sep = false;
	foreach ( $thread['items'] as $c ) {
		if ( $c['new'] && ! $sep ) {
			echo '<div class="cmt-sep" data-talk-sep><span>Новые</span></div>';
			$sep = true;
		}
		office_comment_item( $c, $manage );
	}
	echo '</div>';
	if ( $archived ) {
		echo '<p class="talk__empty">Задача в архиве: писать в ней нельзя.</p>';
	} else {
		printf( '<div class="talk__compose" data-talk-compose data-hint="%s"></div>', esc_attr( $manage ? 'Видят клиенты проекта' : 'Видит владелица проекта' ) );
	}
	echo '</section>';
}
