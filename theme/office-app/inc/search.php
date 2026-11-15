<?php
/**
 * Экран поиска и вывод результатов (ТЗ, раздел 6, экран 11).
 *
 * @package Office\App
 */

defined( 'ABSPATH' ) || exit;

/**
 * Экран поиска: запрос и флажок архива берутся из адреса, результат считает плагин тем же кодом, что и REST.
 *
 * @return array<string,mixed>
 */
function office_app_search_screen(): array {
	// phpcs:disable WordPress.Security.NonceVerification.Recommended, WordPress.Security.ValidatedSanitizedInput.InputNotSanitized, WordPress.Security.ValidatedSanitizedInput.MissingUnslash -- чтение адреса, ничего не меняет; строка нормализуется в Search::run().
	$q       = isset( $_GET['q'] ) && is_string( $_GET['q'] ) ? Office\Core\Text::line( wp_unslash( $_GET['q'] ) ) : '';
	$archive = isset( $_GET['archive'] ) && '1' === $_GET['archive'];
	// phpcs:enable

	$result = null;
	$error  = '';
	if ( '' !== $q ) {
		$found = Office\Core\Search::run( get_current_user_id(), $q, $archive );
		if ( is_wp_error( $found ) ) {
			$error = $found->get_error_message();
		} else {
			$result = $found;
		}
	}

	return office_app_make_screen(
		'search',
		'' === $q ? 'Поиск' : 'Поиск: ' . $q,
		200,
		'search',
		array(
			'q'       => $q,
			'archive' => $archive,
			'result'  => $result,
			'error'   => $error,
		)
	);
}

/**
 * Подписи видов результата.
 *
 * @param array<string,mixed> $item Результат поиска.
 */
function office_search_kind( array $item ): string {
	if ( 'node' === $item['type'] ) {
		return array(
			'project'   => 'Проект',
			'direction' => 'Направление',
			'task'      => 'Задача',
			'subtask'   => 'Подзадача',
		)[ $item['kind'] ] ?? 'Задача';
	}
	if ( 'note' === $item['type'] ) {
		return 1 === count( $item['path'] ) ? 'Пост проекта' : 'Пост';
	}
	if ( 'prompt' === $item['type'] ) {
		return array(
			'common'  => 'Общий промт',
			'private' => 'Частный промт',
			'extra'   => 'Дополнительный промт',
		)[ $item['kind'] ] ?? 'Промт';
	}
	$label = office_card_types()[ (string) $item['card_type'] ][0] ?? 'Карточка';
	return 'reference' === $item['source'] ? 'Справочник · ' . $label : 'Информация · ' . $label;
}

/**
 * Одна строка результата: значок, заголовок-ссылка, вид и путь до объекта, фрагмент текста. Слова запроса подсвечены.
 *
 * @param array<string,mixed> $item  Результат из Search::run().
 * @param string[]            $terms Основы слов запроса.
 */
function office_search_hit( array $item, array $terms ): void {
	$highlight = static fn( string $text ): string => Office\Core\Search::highlight( $text, $terms );

	if ( 'node' === $item['type'] ) {
		$lead = null !== $item['status']
			? '<span class="st-dot" data-status="' . esc_attr( (string) $item['status'] ) . '" title="' . esc_attr( OFFICE_APP_STATUSES[ (string) $item['status'] ] ?? '' ) . '"></span>'
			: office_icon( 'project' === $item['kind'] ? 'projects' : 'list-tree', 'icon--sm' );
	} elseif ( 'note' === $item['type'] ) {
		$lead = office_icon( 'note', 'icon--sm' );
	} elseif ( 'prompt' === $item['type'] ) {
		$lead = office_icon( 'prompt', 'icon--sm' );
	} else {
		$lead = office_icon( office_card_types()[ (string) $item['card_type'] ][1] ?? 'database', 'icon--sm' );
	}
	$title = $item['title'];
	?>
	<li class="hit" data-hit="<?php echo esc_attr( (string) $item['type'] ); ?>" data-id="<?php echo (int) $item['id']; ?>"<?php echo $item['archived'] ? ' data-archived' : ''; ?>>
		<span class="hit__lead" aria-hidden="true"><?php echo $lead; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></span>
		<div class="hit__body">
			<div class="hit__head">
				<a class="hit__title<?php echo null === $title ? ' hit__title--none' : ''; ?>" href="<?php echo esc_url( (string) $item['url'] ); ?>"><?php echo null === $title ? 'Без заголовка' : $highlight( $title ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- highlight() экранирует. ?></a>
				<?php if ( $item['archived'] ) : ?>
					<span class="hit__tag">в архиве</span>
				<?php endif; ?>
			</div>
			<p class="hit__meta">
				<span class="hit__kind"><?php echo esc_html( office_search_kind( $item ) ); ?></span>
				<?php foreach ( $item['path'] as $office_crumb ) : ?>
					<span class="hit__sep" aria-hidden="true">/</span>
					<a class="hit__crumb" href="<?php echo esc_url( (string) $office_crumb['url'] ); ?>"><?php echo esc_html( (string) $office_crumb['title'] ); ?></a>
				<?php endforeach; ?>
			</p>
			<?php if ( '' !== $item['snippet'] ) : ?>
				<p class="hit__snippet"><?php echo $highlight( (string) $item['snippet'] ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- highlight() экранирует. ?></p>
			<?php endif; ?>
		</div>
	</li>
	<?php
}
