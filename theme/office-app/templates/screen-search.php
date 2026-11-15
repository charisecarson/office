<?php
/**
 * Поиск (экран 11): форма, итог и группы результатов с путём до объекта.
 *
 * @package Office\App
 *
 * @var array<string,mixed> $args Экран.
 */

defined( 'ABSPATH' ) || exit;

$office_q       = (string) $args['data']['q'];
$office_archive = (bool) $args['data']['archive'];
$office_result  = $args['data']['result'];
$office_error   = (string) $args['data']['error'];
$office_manage  = office_can_manage();
$office_groups  = array(
	'nodes' => array( 'Проекты и задачи', 'title-nodes' ),
	'notes' => array( 'Посты', 'title-notes' ),
);
if ( $office_manage ) {
	$office_groups['cards']   = array( 'Карточки', 'title-cards' );
	$office_groups['prompts'] = array( 'Промты', 'title-prompts' );
}
$office_total = 0;
$office_more  = false;
if ( $office_result ) {
	foreach ( $office_groups as $office_key => $office_unused ) {
		$office_total += count( $office_result[ $office_key ]['items'] );
		$office_more   = $office_more || $office_result[ $office_key ]['more'];
	}
}
?>
<main class="main" id="main" data-search>
	<div class="page">

		<header class="page-head">
			<div class="page-head__top">
				<?php echo office_nav_toggle(); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
			</div>
			<div class="page-head__title-row">
				<h1 class="page-title">Поиск</h1>
			</div>
			<form class="search-form" role="search" method="get" action="<?php echo esc_url( home_url( '/search/' ) ); ?>" data-search-form>
				<label class="sr" for="search-q">Что искать</label>
				<input class="input search-form__input" id="search-q" type="search" name="q" value="<?php echo esc_attr( $office_q ); ?>" placeholder="<?php echo $office_manage ? 'Задачи, посты, карточки, промты' : 'Задачи и посты'; ?>" maxlength="200" autocomplete="off" enterkeyhint="search"<?php echo '' === $office_q ? ' autofocus' : ''; ?>>
				<button class="btn btn--primary" type="submit"><?php echo office_icon( 'search', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Найти</button>
				<?php if ( $office_manage ) : ?>
					<label class="switch"><input type="checkbox" name="archive" value="1" data-search-archive<?php checked( $office_archive ); ?>>Искать и в архиве</label>
				<?php endif; ?>
			</form>
			<?php if ( $office_result ) : ?>
				<p class="page-head__meta" data-search-meta>
					<?php
					echo esc_html(
						$office_total
							? 'Найдено ' . $office_total . ( $office_more ? '+' : '' ) . ': '
								. implode(
									', ',
									array_filter(
										array(
											count( $office_result['nodes']['items'] ) ? office_count( count( $office_result['nodes']['items'] ), 'проект или задача', 'проекта или задачи', 'проектов и задач' ) : '',
											count( $office_result['notes']['items'] ) ? office_count( count( $office_result['notes']['items'] ), 'пост', 'поста', 'постов' ) : '',
											$office_manage && count( $office_result['cards']['items'] ) ? office_count( count( $office_result['cards']['items'] ), 'карточка', 'карточки', 'карточек' ) : '',
											$office_manage && count( $office_result['prompts']['items'] ) ? office_count( count( $office_result['prompts']['items'] ), 'промт', 'промта', 'промтов' ) : '',
										)
									)
								)
							: 'Ничего не найдено.'
					);
					echo esc_html( 'like' === $office_result['engine'] ? ' Полнотекстового индекса нет, поиск идёт медленнее.' : '' );
					?>
				</p>
			<?php endif; ?>
		</header>

		<?php if ( '' === $office_q ) : ?>
			<p class="empty" data-search-hint>
				<?php echo $office_manage ? 'Ищу по названиям проектов и задач, постам, карточкам информации и справочника и промтам досок.' : 'Поиск по названиям проектов и задач и по постам, открытым для вас.'; ?> Слова ищутся по началу: «страниц» найдёт «страницы» и «страницей». Если слов несколько, должны найтись все.
			</p>
		<?php elseif ( $office_error ) : ?>
			<p class="empty" role="alert" data-search-error><?php echo esc_html( $office_error ); ?></p>
		<?php elseif ( ! $office_total ) : ?>
			<p class="empty" data-search-none>
				<?php echo esc_html( 'По запросу «' . $office_q . '» ничего нет.' ); ?>
				<?php echo $office_archive || ! $office_manage ? '' : ' Если искал в архиве, включи «Искать и в архиве».'; ?>
			</p>
		<?php else : ?>
			<?php foreach ( $office_groups as $office_key => $office_group ) : ?>
				<?php $office_items = $office_result[ $office_key ]['items']; ?>
				<?php if ( ! $office_items ) : ?>
					<?php continue; ?>
				<?php endif; ?>
				<section class="group" aria-labelledby="<?php echo esc_attr( $office_group[1] ); ?>" data-search-group="<?php echo esc_attr( $office_key ); ?>">
					<div class="block__head">
						<h2 class="section-title" id="<?php echo esc_attr( $office_group[1] ); ?>"><?php echo esc_html( $office_group[0] ); ?> <span class="count"><?php echo count( $office_items ) . ( $office_result[ $office_key ]['more'] ? '+' : '' ); ?></span></h2>
						<?php if ( $office_result[ $office_key ]['more'] ) : ?>
							<span class="block__meta">Показаны первые <?php echo (int) $office_result['limit']; ?>, уточни запрос</span>
						<?php endif; ?>
					</div>
					<ul class="panel hits">
						<?php
						foreach ( $office_items as $office_item ) {
							office_search_hit( $office_item, $office_result['terms'] );
						}
						?>
					</ul>
				</section>
			<?php endforeach; ?>
		<?php endif; ?>

	</div>
</main>
