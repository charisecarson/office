<?php
/**
 * Настройки: группы проектов, лимит файла, сведения о сервере.
 *
 * @package Office\App
 */

defined( 'ABSPATH' ) || exit;

$office_groups   = Office\Core\Groups::all();
$office_settings = Office\Core\Settings::to_array();
$office_ip       = Office\Core\Login_Limiter::client_ip();
$office_proxy    = defined( 'OFFICE_TRUSTED_PROXY_HEADER' ) ? (string) OFFICE_TRUSTED_PROXY_HEADER : '';

$office_group_row = static function ( array $g ): void {
	$office_busy = $g['total'] > 0;
	?>
	<li class="row" data-id="<?php echo (int) $g['id']; ?>">
		<span class="grip" data-grip title="Перетащи, чтобы изменить порядок. С клавиатуры: Alt + ↑ / ↓"><?php echo office_icon( 'grip' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></span>
		<input class="row__input" type="text" value="<?php echo esc_attr( $g['name'] ); ?>" data-saved="<?php echo esc_attr( $g['name'] ); ?>" maxlength="100" aria-label="Название группы" data-group-name>
		<span class="row__meta" data-group-count><?php echo esc_html( $g['total'] ? office_count( $g['total'], 'проект', 'проекта', 'проектов' ) : 'нет проектов' ); ?></span>
		<button class="icon-btn icon-btn--sm row__ghost" type="button" data-group-delete
			<?php disabled( $office_busy ); ?>
			aria-label="<?php echo esc_attr( 'Удалить группу «' . $g['name'] . '»' ); ?>"
			title="<?php echo esc_attr( $office_busy ? 'В группе есть проекты, удалить нельзя' : 'Удалить группу' ); ?>"><?php echo office_icon( 'trash' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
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
					<a class="text-link" href="<?php echo esc_url( wp_logout_url( home_url( '/' ) ) ); ?>">Выйти</a>
				</div>
			</div>
			<div class="page-head__title-row">
				<h1 class="page-title">Настройки</h1>
			</div>
		</header>

		<section class="group" aria-labelledby="set-groups-title">
			<div class="block__head">
				<h2 class="section-title" id="set-groups-title">Группы проектов <span class="count" data-groups-count><?php echo count( $office_groups ); ?></span></h2>
			</div>
			<div class="panel">
				<ul data-groups>
					<?php array_map( $office_group_row, $office_groups ); ?>
				</ul>
				<template data-group-template>
					<?php
					$office_group_row(
						array(
							'id'    => 0,
							'name'  => '',
							'total' => 0,
						)
					);
					?>
				</template>
				<form class="add-row" data-group-add>
					<?php echo office_icon( 'plus', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
					<input type="text" name="name" maxlength="100" autocomplete="off" placeholder="Новая группа" aria-label="Новая группа">
					<span class="add-row__hint">Enter — добавить</span>
				</form>
			</div>
		</section>

		<section class="group" aria-labelledby="set-tags-title">
			<div class="block__head">
				<h2 class="section-title" id="set-tags-title">Теги карточек</h2>
			</div>
			<div class="panel" data-tags></div>
			<p class="field__hint tags-hint">Одни теги на «Информацию» проектов и «Справочник». Встроенные можно переименовать и сменить значок, удалить нельзя. Карточки удалённого тега становятся «Данными». В Markdown тег пишется в квадратных скобках: <code>[доступы]</code>.</p>
		</section>

		<?php office_view( 'parts/settings-clients' ); ?>

		<section class="group" aria-labelledby="set-mail-title">
			<div class="block__head">
				<h2 class="section-title" id="set-mail-title">Письма о комментариях</h2>
			</div>
			<div class="panel">
				<div class="row row--lg">
					<span class="row__text">Присылать мне письма о комментариях клиентов<span class="client__sub"><?php echo esc_html( implode( ', ', array_map( static fn( $u ) => $u->user_email, get_users( array( 'capability' => 'office_manage' ) ) ) ) ); ?> · не чаще раза в 30 минут по задаче</span></span>
					<label class="switch"><input type="checkbox" data-comment-mail<?php checked( $office_settings['comment_mail'] ); ?> aria-label="Присылать письма о комментариях клиентов"><span class="sr">Присылать</span></label>
				</div>
			</div>
		</section>

		<section class="group" aria-labelledby="set-files-title">
			<div class="block__head">
				<h2 class="section-title" id="set-files-title">Файлы</h2>
			</div>
			<form class="panel settings-form" data-settings-form novalidate>
				<label class="field">
					<span class="field__label">Лимит размера файла, МБ</span>
					<input class="input input--num" type="number" name="max_file_mb" min="1" max="<?php echo (int) $office_settings['host_limit_mb']; ?>" step="1" required value="<?php echo (int) $office_settings['max_file_mb']; ?>">
				</label>
				<p class="field__hint">Хостинг принимает файлы до <?php echo (int) $office_settings['host_limit_mb']; ?> МБ.</p>
				<p class="form-msg" role="alert" hidden data-form-msg></p>
				<button class="btn btn--primary" type="submit">Сохранить</button>
			</form>
			<div class="panel settings-form" data-files-check>
				<p class="field__label">Защита каталога файлов</p>
				<p class="field__hint">Файлы лежат в <code>uploads/office-private</code>, прямой доступ к ним закрыт файлом <code>.htaccess</code>. На некоторых хостингах правила из него не действуют: проверка пробует открыть пробный файл по прямой ссылке.</p>
				<p class="form-msg" role="status" hidden data-files-check-msg></p>
				<button class="btn btn--soft" type="button" data-files-check-run>Проверить каталог</button>
			</div>
		</section>

		<section class="group" aria-labelledby="set-server-title">
			<div class="block__head">
				<h2 class="section-title" id="set-server-title">Сервер</h2>
			</div>
			<dl class="panel facts">
				<dt>Соединение</dt>
				<dd><?php echo is_ssl() ? 'HTTPS' : '<strong class="warn">не HTTPS</strong> — включи перенаправление на HTTPS в панели хостинга или проверь настройку прокси (docs/INSTALL.md)'; ?></dd>
				<dt>Твой IP глазами сервера</dt>
				<dd>
					<?php echo esc_html( $office_ip ); ?>
					<span class="facts__note"><?php echo esc_html( $office_proxy ? 'из заголовка ' . $office_proxy : 'из REMOTE_ADDR' ); ?></span>
				</dd>
				<dt>Схема базы</dt>
				<dd>версия <?php echo (int) Office\Core\Schema::installed_version(); ?></dd>
				<dt>Поиск</dt>
				<dd>
					<?php $office_ft = Office\Core\Schema::fulltext_status(); ?>
					<?php if ( $office_ft['ready'] ) : ?>
						полнотекстовый индекс создан<span class="facts__note"><?php echo esc_html( 'слова короче ' . max( 3, $office_ft['min_token'] ) . ' знаков ищутся без индекса' ); ?></span>
					<?php else : ?>
						<strong class="warn">индекса нет</strong> — поиск работает без него и медленнее. Деактивируй и снова активируй плагин «Office Core», индекс создастся заново (docs/INSTALL.md)
					<?php endif; ?>
				</dd>
				<dt>Версии</dt>
				<dd>WordPress <?php echo esc_html( get_bloginfo( 'version' ) ); ?>, PHP <?php echo esc_html( PHP_VERSION ); ?>, плагин <?php echo esc_html( OFFICE_CORE_VERSION ); ?>, тема <?php echo esc_html( OFFICE_APP_VERSION ); ?></dd>
			</dl>
		</section>

	</div>
</main>
