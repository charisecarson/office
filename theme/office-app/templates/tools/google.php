<?php
/**
 * Шаблон вкладки «Из Google»: встроенный документ, таблица или презентация во всю область вкладки.
 *
 * @package Office\App
 *
 * @var array<string,mixed> $args Данные экрана инструмента.
 */

defined( 'ABSPATH' ) || exit;

$office_vals  = (array) ( $args['values']['values'] ?? array() );
$office_url   = (string) ( $office_vals['cfg.url'] ?? '' );
$office_mode  = 'edit' === ( $office_vals['cfg.mode'] ?? 'preview' ) ? 'edit' : 'preview';
$office_title = (string) ( $office_vals['cfg.tab'] ?? $office_vals['cfg.title'] ?? $args['title'] ?? 'Google Документ' );
?>
<div class="gpage" data-gpage data-mode="<?php echo esc_attr( $office_mode ); ?>">
	<div class="gpage__fbar" data-gpage-fbar hidden>
		<span class="gpage__ftitle" data-gpage-ftitle><?php echo esc_html( $office_title ); ?></span>
		<div class="gpage__facts">
			<div class="seg gpage__seg" role="group" aria-label="Режим документа" data-gpage-mode-group>
				<button class="seg__b" type="button" data-gpage-mode="preview" aria-pressed="<?php echo 'preview' === $office_mode ? 'true' : 'false'; ?>">Просмотр</button>
				<button class="seg__b" type="button" data-gpage-mode="edit" aria-pressed="<?php echo 'edit' === $office_mode ? 'true' : 'false'; ?>">Правка</button>
			</div>
			<a class="sbtn iobtn" href="<?php echo '' !== $office_url ? esc_url( $office_url ) : '#'; ?>" target="_blank" rel="noopener noreferrer" data-gpage-open<?php echo '' === $office_url ? ' hidden' : ''; ?>><?php echo office_icon( 'arrow-up-right', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Открыть в Google</a>
			<button class="sbtn iobtn" type="button" data-gpage-exit><?php echo office_icon( 'minimize', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Свернуть</button>
		</div>
	</div>
	<div class="gpage__empty" data-gpage-empty<?php echo '' !== $office_url ? ' hidden' : ''; ?>>
		<div class="gpage__empty-card">
			<?php echo office_icon( 'doc', 'icon--lg' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
			<h2 class="gpage__empty-title">Подключи Google Документ, Таблицу или Презентацию</h2>
			<p class="gpage__empty-desc">Вставь обычную ссылку <code>docs.google.com/...</code> — файл откроется прямо здесь во всю область вкладки. Доступ к файлу регулируется в Google.</p>
			<button class="btn btn--primary" type="button" data-gpage-set-url>Вставить ссылку Google</button>
		</div>
	</div>
	<div class="gpage__stage" data-gpage-stage<?php echo '' === $office_url ? ' hidden' : ''; ?>></div>
</div>
