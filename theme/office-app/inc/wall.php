<?php
/**
 * Вывод «Справочника» и «Информации» проекта в формате блога: левая колонка фильтров, панель вида и сортировки, карточки.
 * Тот же вывод читают скрипты: шаблон для новой карточки строится той же функцией.
 *
 * @package Office\App
 */

defined( 'ABSPATH' ) || exit;

/**
 * Теги карточек по коду: подпись, значок, множественное число для фильтра.
 *
 * @return array<string,array{0:string,1:string,2:string}>
 */
function office_card_types(): array {
	static $types = null;
	if ( null === $types ) {
		$types = array();
		foreach ( Office\Core\Card_Tags::all() as $tag ) {
			$types[ $tag['slug'] ] = array( $tag['label'], $tag['icon'], $tag['plural'] );
		}
	}
	return $types;
}

/**
 * Пустая карточка для шаблона скрипта.
 *
 * @return array<string,mixed>
 */
function office_blank_card(): array {
	return array(
		'id'         => 0,
		'title'      => '',
		'card_type'  => 'article',
		'view'       => '',
		'section_id' => 0,
		'favorite'   => false,
		'pinned'     => false,
		'created_at' => '',
		'position'   => 0,
	);
}

/**
 * Короткая русская дата для карточки («12 декабря» или «12 декабря 2025»).
 *
 * @param string $iso Дата в ISO-8601.
 */
function office_wall_date( string $iso ): string {
	if ( '' === $iso ) {
		return '';
	}
	$ts = strtotime( $iso );
	if ( false === $ts ) {
		return '';
	}
	$months = array( 1 => 'января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря' );
	$day    = (int) gmdate( 'j', $ts );
	$month  = $months[ (int) gmdate( 'n', $ts ) ] ?? '';
	$year   = (int) gmdate( 'Y', $ts );
	$now_y  = (int) gmdate( 'Y' );
	return $year === $now_y ? "$day $month" : "$day $month $year";
}

/**
 * Карта «id раздела => название» для быстрого вывода подписи раздела в карточке.
 *
 * @param array<string,mixed> $wall Стена из Wall::get().
 * @return array<int,string>
 */
function office_wall_section_names( array $wall ): array {
	$map = array();
	foreach ( $wall['sections'] ?? array() as $sec ) {
		$map[ (int) $sec['id'] ] = (string) $sec['name'];
	}
	return $map;
}

/**
 * Карточка блога (Справочник / Информация проекта):
 * заголовок, превью текста (для промта — светлая рамка с кнопкой «Копировать» в стиле сайта),
 * нижняя строка под лёгкой чертой: тип, раздел, дата слева; избранное, закреп, «…» и ручка порядка справа.
 *
 * @param array<string,mixed> $card          Карточка из Notes::shape().
 * @param array<int,string>   $section_names Карта разделов (id => название).
 */
function office_wall_card( array $card, array $section_names = array() ): void {
	$id       = (int) ( $card['id'] ?? 0 );
	$types    = office_card_types();
	$raw_type = (string) ( $card['card_type'] ?? 'article' );
	$type     = isset( $types[ $raw_type ] ) ? $raw_type : ( isset( $types['article'] ) ? 'article' : 'data' );
	$title    = (string) ( $card['title'] ?? '' );
	$label    = $types[ $type ][0];
	$icon     = $types[ $type ][1];
	$view     = (string) ( $card['view'] ?? '' );
	$sec_id   = (int) ( $card['section_id'] ?? 0 );
	$sec_name = $sec_id > 0 ? ( $section_names[ $sec_id ] ?? '' ) : '';
	$favorite = ! empty( $card['favorite'] );
	$pinned   = ! empty( $card['pinned'] );
	$created  = (string) ( $card['created_at'] ?? '' );
	$date_txt = office_wall_date( $created );
	$pos      = (int) ( $card['position'] ?? 0 );

	$plain_prompt = 'prompt' === $type && '' !== $view && ! str_contains( $view, 'class="prompt"' );

	printf(
		'<article class="wc" id="card-%1$d" data-card="%1$d" data-type="%2$s" data-section="%3$d" data-created="%4$s" data-pos="%5$d"%6$s%7$s tabindex="0" aria-label="%8$s">',
		(int) $id,
		esc_attr( $type ),
		(int) $sec_id,
		esc_attr( $created ),
		(int) $pos,
		$favorite ? ' data-fav' : '',
		$pinned ? ' data-pinned' : '',
		esc_attr( $title )
	);

	printf( '<h3 class="wc__t" data-card-title>%s</h3>', esc_html( $title ) );

	if ( $plain_prompt ) {
		echo '<div class="wc__b prose" data-card-body>';
		echo '<div class="prompt" data-card-plain-prompt>';
		echo '<div class="prompt__bar">';
		printf(
			'<button class="sbtn wc__pcopy" type="button" data-card-copy>%s<span>Копировать</span></button>',
			office_icon( 'copy', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		);
		echo '</div>';
		printf( '<div class="prompt__body">%s</div>', $view ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- HTML прошёл Sanitizer.
		echo '</div></div>';
	} else {
		printf(
			'<div class="wc__b prose" data-card-body%s>%s</div>',
			'' === $view ? ' hidden' : '',
			$view // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- HTML прошёл Sanitizer.
		);
	}

	echo '<footer class="wc__foot">';
	echo '<div class="wc__meta">';
	printf( '<span class="wc__k" data-card-type>%s<span>%s</span></span>', office_icon( $icon, 'icon--sm' ), esc_html( $label ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	printf(
		'<span class="wc__sec" data-card-section%s>%s</span>',
		'' === $sec_name ? ' hidden' : '',
		esc_html( $sec_name )
	);
	printf(
		'<time class="wc__date" data-card-date datetime="%s"%s>%s</time>',
		esc_attr( $created ),
		'' === $date_txt ? ' hidden' : '',
		esc_html( $date_txt )
	);
	echo '</div>';

	echo '<div class="wc__acts">';
	printf(
		'<button class="wc__ib wc__star" type="button" data-card-fav aria-pressed="%1$s" aria-label="%2$s" title="%2$s">%3$s</button>',
		$favorite ? 'true' : 'false',
		esc_attr( $favorite ? 'Убрать из избранного' : 'В избранное' ),
		office_icon( 'star', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	printf(
		'<button class="wc__ib wc__pin" type="button" data-card-pin aria-pressed="%1$s" aria-label="%2$s" title="%2$s">%3$s</button>',
		$pinned ? 'true' : 'false',
		esc_attr( $pinned ? 'Открепить' : 'Закрепить' ),
		office_icon( 'pin', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	printf(
		'<button class="wc__ib wc__more" type="button" data-card-menu aria-haspopup="menu" aria-expanded="false" aria-label="%s" title="Действия">%s</button>',
		esc_attr( 'Действия с записью «' . $title . '»' ),
		office_icon( 'more', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	printf(
		'<button class="wc__ib wc__grip" type="button" data-card-grip aria-label="%s" title="Перетащи для порядка (в сортировке «Вручную»)">%s</button>',
		esc_attr( 'Порядок записи «' . $title . '»: Alt + ↑ / ↓' ),
		office_icon( 'grip', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	echo '</div>';
	echo '</footer>';
	echo '</article>';
}

/**
 * Левая колонка фильтров блога: поиск без белой заливки, разделы (чекбоксы без цветных кружков), типы записи (чекбоксы), избранное и сброс.
 *
 * @param array<string,mixed> $wall Стена из Wall::get().
 */
function office_wall_sidebar( array $wall ): void {
	$sections    = $wall['sections'] ?? array();
	$unsectioned = (int) ( $wall['unsectioned'] ?? 0 );
	$favorites   = (int) ( $wall['favorites'] ?? 0 );
	?>
	<aside class="wblog-side ps-side" data-wall-side aria-label="Фильтры">
		<div class="wblog-search">
			<?php echo office_icon( 'search', 'icon--sm wblog-search__ic' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
			<input class="wblog-search__in" type="search" data-wall-search placeholder="Поиск по записям…" autocomplete="off" aria-label="Поиск по записям">
			<button class="wblog-search__clr" type="button" data-wall-search-clear aria-label="Очистить поиск" hidden><?php echo office_icon( 'x', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
		</div>

		<section class="wblog-fg" aria-label="Разделы">
			<div class="wblog-fg__h">
				<span class="wblog-fg__t">Разделы</span>
				<button class="wblog-fg__act" type="button" data-sections-manage>Настроить</button>
			</div>
			<div class="wl-cks" data-section-list>
				<?php foreach ( $sections as $office_s ) : ?>
					<label class="wl-ck" data-sec-row="<?php echo (int) $office_s['id']; ?>">
						<input class="check" type="checkbox" value="<?php echo (int) $office_s['id']; ?>" data-section-filter>
						<span class="wl-ck__n"><?php echo esc_html( $office_s['name'] ); ?></span>
						<small data-section-count="<?php echo (int) $office_s['id']; ?>"><?php echo (int) $office_s['count']; ?></small>
					</label>
				<?php endforeach; ?>
				<label class="wl-ck" data-sec-row="none"<?php echo $unsectioned > 0 ? '' : ' hidden'; ?>>
					<input class="check" type="checkbox" value="none" data-section-filter>
					<span class="wl-ck__n">Без раздела</span>
					<small data-section-count="none"><?php echo (int) $unsectioned; ?></small>
				</label>
			</div>
			<p class="wblog-fg__empty" data-section-empty<?php echo ( ! empty( $sections ) || $unsectioned > 0 ) ? ' hidden' : ''; ?>>Разделов пока нет</p>
		</section>

		<section class="wblog-fg" aria-label="Тип записи">
			<div class="wblog-fg__h">
				<span class="wblog-fg__t">Тип записи</span>
			</div>
			<div class="wl-cks" data-type-list>
				<?php foreach ( office_card_types() as $office_key => $office_type ) : ?>
					<?php $office_cnt = (int) ( $wall['types'][ $office_key ] ?? 0 ); ?>
					<label class="wl-ck" data-type-pill="<?php echo esc_attr( $office_key ); ?>"<?php echo $office_cnt > 0 ? '' : ' hidden'; ?>>
						<input class="check" type="checkbox" value="<?php echo esc_attr( $office_key ); ?>" data-type-filter>
						<span class="wl-ck__n"><?php echo esc_html( $office_type[2] ); ?></span>
						<small data-type-count="<?php echo esc_attr( $office_key ); ?>"><?php echo (int) $office_cnt; ?></small>
					</label>
				<?php endforeach; ?>
			</div>
		</section>

		<section class="wblog-fg" aria-label="Быстрые фильтры">
			<div class="wl-cks">
				<label class="wl-ck">
					<input class="check" type="checkbox" data-fav-filter>
					<span class="wl-ck__n">Только избранные</span>
					<small data-fav-count><?php echo (int) $favorites; ?></small>
				</label>
			</div>
		</section>

		<button class="wl-reset" type="button" data-wall-reset-side hidden>Сбросить фильтры</button>
	</aside>
	<?php
}

/**
 * Верхняя панель над лентой: кнопка сворачивания фильтров, счётчик, вид (Лента / 2 колонки / 3 колонки), сортировка.
 *
 * @param array<string,mixed> $wall Стена из Wall::get().
 */
function office_wall_toolbar( array $wall ): void {
	$total = (int) ( $wall['total'] ?? 0 );
	?>
	<div class="wblog-bar">
		<button class="icon-btn wblog-sidebtn" type="button" data-wall-side-toggle aria-expanded="true" aria-label="Скрыть фильтры" title="Скрыть фильтры">
			<?php echo office_icon( 'panel-right', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
			<span class="wblog-sidebtn__t">Фильтры</span>
			<span class="mflt__cnt" data-wall-fcount hidden>0</span>
		</button>
		<span class="wblog-count" data-wall-shown><?php echo esc_html( office_count( $total, 'запись', 'записи', 'записей' ) ); ?></span>
		<div class="wblog-bar__r">
			<div class="wblog-views" role="radiogroup" aria-label="Вид сетки">
				<span class="seg-cols">
					<label class="seg-cols__i"><input class="sr" type="radio" name="wall-cols" value="1" data-wall-cols><span>Лента</span></label>
					<label class="seg-cols__i"><input class="sr" type="radio" name="wall-cols" value="2" checked data-wall-cols><span>2 колонки</span></label>
					<label class="seg-cols__i"><input class="sr" type="radio" name="wall-cols" value="3" data-wall-cols><span>3 колонки</span></label>
				</span>
			</div>
			<select class="select wblog-sort" data-wall-sort aria-label="Сортировка">
				<option value="newest" selected>Сначала новые</option>
				<option value="oldest">Сначала старые</option>
				<option value="manual">Вручную</option>
				<option value="title">По названию</option>
			</select>
		</div>
	</div>
	<?php
}

/**
 * Кнопки стены карточек в строке заголовка: «Новая запись» (общие для справочника и информации проекта).
 */
function office_wall_reference_actions(): void {
	printf(
		'<button class="btn btn--ink" type="button" data-card-new>%s<span>Новая запись</span></button>',
		office_icon( 'plus', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
}

/**
 * Кнопки в заголовке информации проекта: «Новая запись».
 */
function office_wall_new_button(): void {
	office_wall_reference_actions();
}
