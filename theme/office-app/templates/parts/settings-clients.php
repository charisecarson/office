<?php
/**
 * Настройки: клиенты с доступом к проектам в режиме чтения.
 *
 * @package Office\App
 */

defined( 'ABSPATH' ) || exit;

$office_clients  = Office\Core\Clients::all();
$office_projects = Office\Core\Projects::visible( get_current_user_id() );
$office_titles   = array_column( $office_projects, 'title', 'id' );
$office_ids      = array_column( $office_projects, 'id' );
foreach ( $office_clients as $office_c ) {
	$office_ids = array_merge( $office_ids, $office_c['projects'] );
}
$office_open   = Office\Core\Notes::open_counts( $office_ids );
$office_hidden = Office\Core\Nodes::client_hidden_counts( $office_ids );

/**
 * Галочки проектов; проекты в архиве, к которым у клиента остался доступ, подписаны.
 *
 * @param int[] $chosen Проекты клиента.
 */
$office_project_checks = static function ( array $chosen ) use ( $office_projects, $office_titles, $office_open, $office_hidden ): void {
	foreach ( $office_projects as $office_p ) {
		printf(
			'<label class="chip chip--pick"><input class="sr" type="checkbox" name="projects" value="%d" data-notes="%d" data-hidden="%d" data-title="%s"%s>%s</label>',
			(int) $office_p['id'],
			(int) ( $office_open[ (int) $office_p['id'] ] ?? 0 ),
			(int) ( $office_hidden[ (int) $office_p['id'] ] ?? 0 ),
			esc_attr( $office_p['title'] ),
			in_array( (int) $office_p['id'], $chosen, true ) ? ' checked' : '',
			esc_html( $office_p['title'] )
		);
	}
	foreach ( $chosen as $office_id ) {
		if ( isset( $office_titles[ $office_id ] ) ) {
			continue;
		}
		$office_gone = Office\Core\Projects::get( (int) $office_id );
		printf(
			'<label class="chip chip--pick"><input class="sr" type="checkbox" name="projects" value="%d" data-notes="%d" data-hidden="%d" data-title="%s" checked>%s</label>',
			(int) $office_id,
			(int) ( $office_open[ (int) $office_id ] ?? 0 ),
			(int) ( $office_hidden[ (int) $office_id ] ?? 0 ),
			esc_attr( (string) ( $office_gone['title'] ?? 'Проект ' . $office_id ) ),
			esc_html( ( $office_gone['title'] ?? 'Проект ' . $office_id ) . ' (в архиве)' )
		);
	}
};
?>
<section class="group" id="set-clients" aria-labelledby="set-clients-title" data-clients>
	<div class="block__head">
		<h2 class="section-title" id="set-clients-title">Клиенты <span class="count" data-clients-count><?php echo count( $office_clients ); ?></span></h2>
	</div>
	<div class="panel">
		<p class="field__hint client__hint">Клиент входит на тот же адрес и видит только выбранные проекты: дерево задач со статусами, чек-листы и посты, кроме скрытых от клиентов (новые посты задач видны сразу, заметки проекта и импорт скрыты). Группу, задачу или подзадачу можно скрыть целиком в её меню «…»: клиент не увидит ни её, ни то, что внутри. Править он ничего не может. Письма не отправляются: пароль передай сама.</p>
		<ul data-client-list>
			<?php foreach ( $office_clients as $office_c ) : ?>
				<li class="client" data-client="<?php echo (int) $office_c['id']; ?>">
					<details class="client__box">
						<summary class="row row--lg">
							<span class="row__text"><?php echo esc_html( $office_c['name'] ); ?><span class="client__sub"><?php echo esc_html( $office_c['login'] . ' · ' . $office_c['email'] ); ?></span></span>
							<span class="row__meta" data-client-login><?php echo esc_html( $office_c['last_login'] ? 'вход: ' . office_when( $office_c['last_login'] ) : 'ещё не входил' ); ?></span>
							<span class="row__meta" data-client-count><?php echo esc_html( $office_c['projects'] ? office_count( count( $office_c['projects'] ), 'проект', 'проекта', 'проектов' ) : 'нет проектов' ); ?></span>
							<?php echo office_icon( 'chev-down', 'icon--sm icon--chev' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
						</summary>
						<div class="row row--lg client__mail">
							<span class="row__text">Присылать письма об ответах<span class="client__sub">на почту клиента, не чаще раза в 30 минут по задаче</span></span>
							<label class="switch"><input type="checkbox" data-client-mail<?php checked( $office_c['mail'] ); ?> aria-label="Присылать письма об ответах"><span class="sr">Присылать</span></label>
						</div>
						<p class="field__hint client__login"><?php echo esc_html( $office_c['last_login'] ? 'Последний вход: ' . office_when( $office_c['last_login'] ) . '. Входов по логину и паролю: ' . (int) $office_c['logins'] . '.' : 'Ещё не входил.' ); ?></p>
						<form class="client__form" data-client-access novalidate>
							<fieldset class="field">
								<legend class="field__label">Доступ к проектам</legend>
								<div class="picks"><?php $office_project_checks( $office_c['projects'] ); ?></div>
								<p class="field__hint" data-client-open hidden></p>
							</fieldset>
							<button class="btn btn--primary" type="submit">Сохранить доступ</button>
						</form>
						<form class="client__form" data-client-password novalidate>
							<label class="field">
								<span class="field__label">Новый пароль</span>
								<input class="input" type="text" name="password" minlength="<?php echo (int) Office\Core\Clients::PASSWORD_MIN; ?>" maxlength="<?php echo (int) Office\Core\Clients::PASSWORD_MAX; ?>" autocomplete="off" spellcheck="false" data-client-pass>
							</label>
							<div class="client__buttons">
								<button class="btn btn--soft" type="button" data-pass-generate>Придумать</button>
								<button class="btn btn--soft" type="submit">Сменить пароль</button>
							</div>
						</form>
						<p class="form-msg" role="alert" hidden data-client-msg></p>
						<button class="btn btn--ghost client__delete" type="button" data-client-delete data-name="<?php echo esc_attr( $office_c['name'] ); ?>">Удалить клиента</button>
					</details>
				</li>
			<?php endforeach; ?>
		</ul>
		<details class="client client--new" data-client-new>
			<summary class="add-row"><?php echo office_icon( 'plus', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?><span>Добавить клиента</span></summary>
			<form class="client__form" data-client-create novalidate>
				<label class="field"><span class="field__label">Логин</span><input class="input" type="text" name="login" minlength="<?php echo (int) Office\Core\Clients::LOGIN_MIN; ?>" maxlength="<?php echo (int) Office\Core\Clients::LOGIN_MAX; ?>" autocomplete="off" required></label>
				<label class="field"><span class="field__label">Имя (необязательно)</span><input class="input" type="text" name="name" maxlength="<?php echo (int) Office\Core\Clients::NAME_MAX; ?>" autocomplete="off"></label>
				<label class="field"><span class="field__label">Почта</span><input class="input" type="email" name="email" maxlength="100" autocomplete="off" required></label>
				<label class="field">
					<span class="field__label">Пароль</span>
					<input class="input" type="text" name="password" minlength="<?php echo (int) Office\Core\Clients::PASSWORD_MIN; ?>" maxlength="<?php echo (int) Office\Core\Clients::PASSWORD_MAX; ?>" autocomplete="off" spellcheck="false" required data-client-pass>
				</label>
				<fieldset class="field">
					<legend class="field__label">Доступ к проектам</legend>
					<div class="picks"><?php $office_project_checks( array() ); ?></div>
					<p class="field__hint" data-client-open hidden></p>
				</fieldset>
				<p class="form-msg" role="alert" hidden data-client-msg></p>
				<div class="client__buttons">
					<button class="btn btn--soft" type="button" data-pass-generate>Придумать пароль</button>
					<button class="btn btn--primary" type="submit">Создать клиента</button>
				</div>
			</form>
		</details>
	</div>
</section>
