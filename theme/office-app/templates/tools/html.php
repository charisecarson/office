<?php
/**
 * Шаблон вкладки «Из кода страницы»: изолированная песочница (iframe sandbox) во всю ширину вкладки.
 *
 * @package Office\App
 *
 * @var array<string,mixed> $args Данные экрана инструмента.
 */

defined( 'ABSPATH' ) || exit;

$office_vals    = (array) ( $args['values']['values'] ?? array() );
$office_has     = '' !== trim( (string) ( $office_vals['page.html'] ?? '' ) );
$office_persist = '1' === ( $office_vals['cfg.persist'] ?? '0' );
$office_pid     = (int) ( $args['project']['id'] ?? 0 );
$office_key     = (string) ( $args['tool'] ?? '' );
$office_sandbox = home_url( '/office-sandbox/' . $office_pid . '/' . $office_key . '/' );
$office_title   = (string) ( $office_vals['cfg.tab'] ?? $office_vals['cfg.title'] ?? $args['title'] ?? 'Своя страница' );
?>
<div class="hpage" data-hpage data-sandbox-url="<?php echo esc_url( $office_sandbox ); ?>" data-persist="<?php echo $office_persist ? '1' : '0'; ?>">
	<div class="hpage__fbar" data-hpage-fbar hidden>
		<span class="hpage__ftitle" data-hpage-ftitle><?php echo esc_html( $office_title ); ?></span>
		<div class="hpage__facts">
			<button class="sbtn iobtn" type="button" data-hpage-reload><?php echo office_icon( 'repeat', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Обновить</button>
			<button class="sbtn iobtn" type="button" aria-haspopup="dialog" data-hpage-edit-code><?php echo office_icon( 'code', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Код</button>
			<button class="sbtn iobtn" type="button" data-hpage-exit><?php echo office_icon( 'minimize', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Свернуть</button>
		</div>
	</div>
	<div class="hpage__empty" data-hpage-empty<?php echo $office_has ? ' hidden' : ''; ?>>
		<div class="hpage__empty-card">
			<?php echo office_icon( 'code', 'icon--lg' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
			<h2 class="hpage__empty-title">Добавь HTML-код страницы</h2>
			<p class="hpage__empty-desc">Вставь полный код (HTML + CSS + JS) или загрузи <code>.html</code>-файл до 3 МБ. Страница работает в изолированной песочнице с поддержкой Google Fonts и популярных CDN.</p>
			<div class="hpage__empty-acts">
				<button class="btn btn--primary" type="button" data-hpage-edit-code>Вставить код или загрузить .html</button>
			</div>
		</div>
	</div>
	<div class="hpage__stage" data-hpage-stage<?php echo ! $office_has ? ' hidden' : ''; ?>></div>
</div>
